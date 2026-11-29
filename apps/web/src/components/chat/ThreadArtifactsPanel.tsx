import { AuthOrchestrationOperateScope, WS_METHODS } from "@t3tools/contracts";
import type { AssetResource, EnvironmentId, ThreadArtifact, ThreadId } from "@t3tools/contracts";
import { useGT, useLocale } from "gt-react";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import {
  Columns2Icon,
  FileTextIcon,
  FilmIcon,
  FolderOpenIcon,
  GlobeIcon,
  ImageIcon,
  PaperclipIcon,
  XIcon,
} from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";

import { useAssetUrlRefresh, useAssetUrlState } from "~/assets/assetUrls";
import { cn } from "~/lib/utils";
import { formatBytes } from "~/lib/formatBytes";
import { threadArtifactsQuery } from "~/state/assets";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { useEnvironmentQuery, useEnvironmentQuerySelector } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { shellEnvironment } from "~/state/shell";
import { useAtomCommand } from "~/state/use-atom-command";
import { AttachmentFilePreview } from "../files/AttachmentFilePreview";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

const groupIcons = {
  image: ImageIcon,
  video: FilmIcon,
  page: GlobeIcon,
  document: FileTextIcon,
};
const groupOrder = ["image", "video", "page", "document"] as const;
type ArtifactFilter = "all" | ThreadArtifact["kind"];

function isUnsupportedArtifactQuery(result: AsyncResult.AsyncResult<unknown, unknown>) {
  if (result._tag !== "Failure") return false;
  const defect = Cause.findDefect(result.cause);
  if (defect._tag !== "Success") return false;
  const message = defect.success instanceof Error ? defect.success.message : defect.success;
  return message === `Unknown request tag: ${WS_METHODS.assetsListThreadArtifacts}`;
}

function useThreadArtifacts(environmentId: EnvironmentId, threadId: ThreadId) {
  const { canReadFiles, isPending } = useFilesystemReadAccess(environmentId);
  const atom = canReadFiles ? threadArtifactsQuery({ environmentId, input: { threadId } }) : null;
  const query = useEnvironmentQuery(atom);
  const isUnsupported = useEnvironmentQuerySelector(atom, isUnsupportedArtifactQuery);
  return { ...query, canReadFiles, isUnsupported, isPending: isPending || query.isPending };
}

export function ThreadArtifactCount({
  environmentId,
  threadId,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}) {
  const query = useThreadArtifacts(environmentId, threadId);
  return query.isSuccess && query.data ? (
    <span className="ms-1 tabular-nums">{query.data.artifacts.length}</span>
  ) : null;
}

export function ThreadArtifactsPanel({
  environmentId,
  threadId,
  onAttachFiles,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  onAttachFiles: (files: File[]) => void;
}) {
  const gt = useGT();
  const query = useThreadArtifacts(environmentId, threadId);
  const artifacts = query.data?.artifacts;

  if (!query.canReadFiles && !query.isPending) {
    return (
      <p className="px-3 py-4 text-sm text-muted-foreground">
        {gt("This connection cannot read host files.")}
      </p>
    );
  }
  if (query.isUnsupported && artifacts === undefined) {
    return (
      <p className="px-3 py-4 text-sm text-muted-foreground" role="alert">
        {gt("This server does not support thread artifacts. Update the environment and reconnect.")}
      </p>
    );
  }
  if (query.error !== null && artifacts === undefined) {
    return (
      <div className="space-y-2 px-3 py-4">
        <p className="text-sm text-muted-foreground" role="alert">
          {gt("Could not load thread artifacts.")}
        </p>
        <Button variant="outline" size="sm" onClick={query.refresh}>
          {gt("Retry")}
        </Button>
      </div>
    );
  }
  if (artifacts === undefined) {
    return (
      <p className="px-3 py-4 text-sm text-muted-foreground" role="status">
        {gt("Loading artifacts…")}
      </p>
    );
  }
  if (artifacts.length === 0) {
    return (
      <p className="px-3 py-4 text-sm text-muted-foreground">
        {gt("No artifacts in this thread yet.")}
      </p>
    );
  }

  return (
    <ThreadArtifactCollection
      key={`${environmentId}:${threadId}`}
      environmentId={environmentId}
      artifacts={artifacts}
      onAttachFiles={onAttachFiles}
    />
  );
}

function ThreadArtifactCollection({
  artifacts,
  environmentId,
  onAttachFiles,
}: {
  artifacts: readonly ThreadArtifact[];
  environmentId: EnvironmentId;
  onAttachFiles: (files: File[]) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [filter, setFilter] = useState<ArtifactFilter>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [compareKeys, setCompareKeys] = useState<readonly string[]>([]);
  const counts = { all: artifacts.length, image: 0, video: 0, page: 0, document: 0 };
  const rows = artifacts.map((artifact) => {
    counts[artifact.kind]++;
    return { artifact, key: JSON.stringify(artifact.resource) };
  });
  const imageRows = rows.filter(({ artifact }) => artifact.kind === "image");
  const filtered =
    filter === "all" ? rows : rows.filter(({ artifact }) => artifact.kind === filter);
  const selected =
    filtered.find(({ key }) => key === selectedKey) ??
    filtered.find(({ artifact }) => artifact.kind === "image") ??
    filtered[0];
  const activeCompareRows = compareKeys
    .map((key) => rows.find((row) => row.key === key && row.artifact.kind === "image"))
    .filter((row): row is NonNullable<typeof row> => row !== undefined);
  const comparePair =
    activeCompareRows.length === 2
      ? ([activeCompareRows[0]!, activeCompareRows[1]!] as const)
      : null;
  const labels = {
    all: gt("All"),
    image: gt("Images"),
    video: gt("Videos"),
    page: gt("Pages"),
    document: gt("Documents"),
  };
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });

  const toggleCompareKey = (key: string) => {
    setCompareKeys((current) => {
      const valid = current.filter((item) => imageRows.some((row) => row.key === item));
      if (valid.includes(key)) {
        return valid.filter((item) => item !== key);
      }
      if (valid.length >= 2) {
        return [valid[1]!, key];
      }
      return [...valid, key];
    });
  };

  const toggleQuickCompare = () => {
    if (comparePair) {
      setCompareKeys([]);
      return;
    }
    if (imageRows.length >= 2) {
      setCompareKeys([imageRows[0]!.key, imageRows[1]!.key]);
    }
  };

  return (
    <section className="min-w-0 space-y-3 px-3 pt-3 pb-2" aria-label={gt("Artifacts")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select
          value={filter}
          onValueChange={(value) => {
            if (value !== null) {
              setFilter(value);
              setSelectedKey(null);
            }
          }}
        >
          <SelectTrigger size="compact" variant="ghost" aria-label={gt("Artifact type")}>
            <SelectValue>{`${labels[filter]} · ${counts[filter]}`}</SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false}>
            {(["all", ...groupOrder] as const).map((kind) => (
              <SelectItem key={kind} value={kind}>
                {`${labels[kind]} · ${counts[kind]}`}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        {imageRows.length >= 2 ? (
          <button
            type="button"
            data-artifact-compare-toggle
            aria-pressed={Boolean(comparePair)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-2xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              comparePair
                ? "border-kawaii-pink/60 bg-kawaii-pink/15 text-kawaii-pink"
                : "border-border/70 bg-muted/40 text-muted-foreground hover:border-kawaii-lavender/50 hover:text-foreground",
            )}
            onClick={toggleQuickCompare}
          >
            <Columns2Icon className="size-3" aria-hidden />
            {comparePair ? gt("Exit A/B") : gt("Compare A/B")}
          </button>
        ) : null}
      </div>
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label={gt("Filter artifacts")}
      >
        {(["all", ...groupOrder] as const)
          .filter((kind) => kind === "all" || counts[kind] > 0)
          .map((kind) => (
            <button
              key={kind}
              type="button"
              data-artifact-filter-pill={kind}
              aria-pressed={filter === kind}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                filter === kind
                  ? "border-kawaii-lavender/60 bg-kawaii-lavender/16 text-foreground"
                  : "border-border/60 bg-transparent text-muted-foreground hover:border-kawaii-pink/45 hover:text-foreground",
              )}
              onClick={() => {
                setFilter(kind);
                setSelectedKey(null);
              }}
            >
              <span>{labels[kind]}</span>
              <span className="opacity-75">{counts[kind]}</span>
            </button>
          ))}
      </div>
      {comparePair ? (
        <ArtifactImageCompare
          key={`${comparePair[0].key}::${comparePair[1].key}`}
          environmentId={environmentId}
          artifactA={comparePair[0].artifact}
          artifactB={comparePair[1].artifact}
          onClose={() => setCompareKeys([])}
        />
      ) : null}
      {selected ? (
        <>
          {!comparePair ? (
            <SelectedThreadArtifact
              key={selected.key}
              artifact={selected.artifact}
              environmentId={environmentId}
              onAttachFiles={onAttachFiles}
            />
          ) : null}
          <ScrollArea scrollFade className="max-h-64 min-h-0" aria-label={gt("Thread artifacts")}>
            <ul className="space-y-0.5 pe-1">
              {filtered.map(({ artifact, key }) => {
                const Icon = groupIcons[artifact.kind];
                const compareSlot = compareKeys.indexOf(key);
                const inCompare = compareSlot !== -1;
                return (
                  <li key={key} className="flex min-w-0 items-center gap-1">
                    <button
                      type="button"
                      aria-pressed={selected.key === key}
                      className={cn(
                        "flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-start text-xs hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        selected.key === key && "bg-muted font-medium",
                      )}
                      onClick={() => setSelectedKey(key)}
                    >
                      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{artifact.name}</span>
                      <time
                        dateTime={new Date(artifact.modifiedAt).toISOString()}
                        className="shrink-0 tabular-nums text-muted-foreground"
                      >
                        {time.format(artifact.modifiedAt)}
                      </time>
                    </button>
                    {artifact.kind === "image" && imageRows.length >= 2 ? (
                      <button
                        type="button"
                        data-artifact-compare-pick={artifact.name}
                        aria-pressed={inCompare}
                        aria-label={
                          inCompare
                            ? gt("Remove {name} from A/B comparison", { name: artifact.name })
                            : gt("Pick {name} for A/B comparison", { name: artifact.name })
                        }
                        className={cn(
                          "inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full border px-1.5 text-3xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                          inCompare
                            ? "border-kawaii-pink/65 bg-kawaii-pink/18 text-kawaii-pink"
                            : "border-border/60 text-muted-foreground hover:border-kawaii-lavender/55 hover:text-foreground",
                        )}
                        onClick={() => toggleCompareKey(key)}
                      >
                        {compareSlot === 0 ? "A" : compareSlot === 1 ? "B" : "A/B"}
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
        </>
      ) : (
        <p className="py-2 text-sm text-muted-foreground">{gt("No artifacts of this type.")}</p>
      )}
    </section>
  );
}

function artifactPreviewResource(artifact: ThreadArtifact): AssetResource | null {
  if (artifact.resource._tag === "attachment") {
    return { ...artifact.resource, disposition: "inline" as const };
  }
  if (artifact.resource._tag === "media-file") {
    return artifact.resource;
  }
  return null;
}

function ArtifactImageCompare({
  environmentId,
  artifactA,
  artifactB,
  onClose,
}: {
  environmentId: EnvironmentId;
  artifactA: ThreadArtifact;
  artifactB: ThreadArtifact;
  onClose: () => void;
}) {
  const gt = useGT();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [split, setSplit] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [failedUrlA, setFailedUrlA] = useState<string | null>(null);
  const [failedUrlB, setFailedUrlB] = useState<string | null>(null);

  const previewA = useAssetUrlState(
    environmentId,
    artifactPreviewResource(artifactA),
    `${artifactA.modifiedAt}:${artifactA.sizeBytes}`,
  );
  const previewB = useAssetUrlState(
    environmentId,
    artifactPreviewResource(artifactB),
    `${artifactB.modifiedAt}:${artifactB.sizeBytes}`,
  );
  const urlA = previewA._tag === "Success" && failedUrlA !== previewA.url ? previewA.url : null;
  const urlB = previewB._tag === "Success" && failedUrlB !== previewB.url ? previewB.url : null;

  const updateSplitFromClientX = (clientX: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplit(Math.max(5, Math.min(95, pct)));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in tests may not provide a capturable pointerId.
    }
    updateSplitFromClientX(event.clientX);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    updateSplitFromClientX(event.clientX);
  };

  const releaseDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore synthetic capture release errors.
    }
  };

  const handleSliderKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setSplit((current) => Math.max(5, current - 5));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setSplit((current) => Math.min(95, current + 5));
    } else if (event.key === "Home") {
      event.preventDefault();
      setSplit(5);
    } else if (event.key === "End") {
      event.preventDefault();
      setSplit(95);
    }
  };

  return (
    <article
      data-artifact-compare-card
      className="overflow-hidden rounded-xl border border-kawaii-lavender/40 bg-card shadow-sm"
      aria-label={gt("Compare {first} and {second}", {
        first: artifactA.name,
        second: artifactB.name,
      })}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-linear-to-r from-kawaii-pink/10 via-kawaii-lavender/10 to-transparent px-2.5 py-1.5 text-2xs">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="rounded-full bg-kawaii-lavender/20 px-1.5 py-0.5 font-semibold text-kawaii-lavender">
            A
          </span>
          <span className="truncate font-medium">{artifactA.name}</span>
          <span className="text-muted-foreground">vs</span>
          <span className="rounded-full bg-kawaii-pink/20 px-1.5 py-0.5 font-semibold text-kawaii-pink">
            B
          </span>
          <span className="truncate font-medium">{artifactB.name}</span>
        </div>
        <button
          type="button"
          aria-label={gt("Close A/B comparison")}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={onClose}
        >
          <XIcon className="size-3" aria-hidden />
        </button>
      </div>
      <div
        ref={stageRef}
        data-artifact-compare-stage
        className="relative aspect-16/10 w-full touch-none overflow-hidden bg-muted/50 select-none"
      >
        <div className="absolute inset-0 grid place-items-center">
          {urlA ? (
            <img
              src={urlA}
              alt={artifactA.name}
              decoding="async"
              draggable={false}
              className="size-full object-contain"
              onError={() => setFailedUrlA(urlA)}
            />
          ) : (
            <span className="text-xs text-muted-foreground" role="status">
              {previewA._tag === "Loading"
                ? gt("Loading file preview…")
                : gt("Preview unavailable")}
            </span>
          )}
        </div>
        <div
          data-artifact-compare-overlay
          className="absolute inset-0 grid place-items-center"
          style={{ clipPath: `inset(0 0 0 ${split}%)` }}
        >
          {urlB ? (
            <img
              src={urlB}
              alt={artifactB.name}
              decoding="async"
              draggable={false}
              className="size-full object-contain"
              onError={() => setFailedUrlB(urlB)}
            />
          ) : (
            <span className="text-xs text-muted-foreground" role="status">
              {previewB._tag === "Loading"
                ? gt("Loading file preview…")
                : gt("Preview unavailable")}
            </span>
          )}
        </div>
        <div
          role="slider"
          tabIndex={0}
          data-artifact-compare-slider
          aria-label={gt("Comparison split position")}
          aria-valuemin={5}
          aria-valuemax={95}
          aria-valuenow={Math.round(split)}
          className="absolute inset-y-0 z-10 w-7 -translate-x-1/2 cursor-ew-resize outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kawaii-pink"
          style={{ left: `${split}%` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={releaseDrag}
          onPointerCancel={releaseDrag}
          onLostPointerCapture={releaseDrag}
          onKeyDown={handleSliderKeyDown}
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-background shadow-sm"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-1/2 grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-linear-to-br from-kawaii-pink to-kawaii-lavender text-3xs font-bold text-primary-foreground shadow-md"
          >
            ⇄
          </span>
        </div>
      </div>
    </article>
  );
}

function SelectedThreadArtifact({
  artifact,
  environmentId,
  onAttachFiles,
}: {
  artifact: ThreadArtifact;
  environmentId: EnvironmentId;
  onAttachFiles: (files: File[]) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const canReveal = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const reveal = useAtomCommand(shellEnvironment.openInEditor, "reveal artifact");
  const resource = artifact.resource;
  const fileResource = resource._tag === "media-file" ? resource : null;
  const attachment =
    resource._tag === "attachment" ? { ...resource, disposition: "inline" as const } : null;
  const media = artifact.kind === "image" || artifact.kind === "video";
  const preview = useAssetUrlState(
    environmentId,
    media ? (attachment ?? fileResource) : null,
    `${artifact.modifiedAt}:${artifact.sizeBytes}`,
  );
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const fileAsset = attachment
    ? { environmentId, attachmentId: attachment.attachmentId }
    : fileResource
      ? { environmentId, resource: fileResource }
      : undefined;
  const Icon = groupIcons[artifact.kind];
  const previewLabel = gt("Preview {name}", { name: artifact.name });
  const date = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(artifact.modifiedAt);

  return (
    <article
      className="overflow-hidden rounded-xl border border-border/70 bg-card"
      aria-label={previewLabel}
    >
      {media ? (
        <div className="grid aspect-16/10 place-items-center overflow-hidden bg-muted/50">
          {preview._tag === "Success" && failedUrl !== preview.url ? (
            artifact.kind === "image" ? (
              <a
                className="block size-full min-h-0 cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                href={preview.url}
                target="_blank"
                rel="noreferrer"
                aria-label={gt("Open image")}
              >
                <img
                  src={preview.url}
                  alt={artifact.name}
                  decoding="async"
                  className="size-full object-contain"
                  onError={() => setFailedUrl(preview.url)}
                />
              </a>
            ) : (
              <video
                controls
                playsInline
                preload="metadata"
                src={preview.url}
                aria-label={artifact.name}
                className="size-full"
                onError={() => setFailedUrl(preview.url)}
              />
            )
          ) : (
            <span
              role="status"
              aria-label={
                preview._tag === "Loading" ? gt("Loading file preview…") : gt("Preview unavailable")
              }
            >
              <Icon className="size-5 text-muted-foreground" aria-hidden />
            </span>
          )}
        </div>
      ) : fileAsset ? (
        <div className="flex aspect-16/10 min-h-0 overflow-hidden border-b border-border/70">
          <AttachmentFilePreview
            key={artifact.modifiedAt}
            name={artifact.name}
            mimeType={artifact.mimeType}
            sizeBytes={artifact.sizeBytes}
            asset={fileAsset}
          />
        </div>
      ) : null}
      <div className="space-y-2 p-2.5">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium [overflow-wrap:anywhere]">{artifact.name}</h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            {formatBytes(artifact.sizeBytes)} · {date}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AttachArtifactButton
            environmentId={environmentId}
            artifact={artifact}
            onAttachFiles={onAttachFiles}
          />
          {canReveal && fileResource ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() =>
                void reveal({
                  environmentId,
                  input: { cwd: fileResource.path, editor: "file-manager", reveal: true },
                })
              }
            >
              <FolderOpenIcon aria-hidden />
              {gt("Open file location")}
            </Button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

async function downloadArtifactFile(
  refreshUrl: () => Promise<string | null>,
  artifact: ThreadArtifact,
  signal: AbortSignal,
): Promise<File | null> {
  const url = await refreshUrl();
  if (signal.aborted) return null;
  if (url === null) throw new Error("Missing artifact URL");
  const response = await fetch(url, { credentials: "omit", signal });
  if (!response.ok) throw new Error(`Artifact download failed: ${response.status}`);
  const blob = await response.blob();
  if (signal.aborted) return null;
  return new File([blob], artifact.name, {
    type: artifact.mimeType,
    lastModified: artifact.modifiedAt,
  });
}

function AttachArtifactButton({
  environmentId,
  artifact,
  onAttachFiles,
}: {
  environmentId: EnvironmentId;
  artifact: ThreadArtifact;
  onAttachFiles: (files: File[]) => void;
}) {
  const gt = useGT();
  const controllerRef = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const resource: AssetResource =
    artifact.resource._tag === "attachment" || artifact.resource._tag === "media-file"
      ? { ...artifact.resource, disposition: "attachment" }
      : artifact.resource;
  const refreshUrl = useAssetUrlRefresh(environmentId, resource);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- never append a download after its thread or panel has unmounted
  useLayoutEffect(() => () => controllerRef.current?.abort(), []);

  const attachLabel = gt("Attach {name} to draft", { name: artifact.name });
  async function attach() {
    if (controllerRef.current !== null) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setStatus("loading");
    try {
      const file = await downloadArtifactFile(refreshUrl, artifact, controller.signal);
      if (file !== null) {
        onAttachFiles([file]);
        setStatus("idle");
      }
    } catch {
      if (!controller.signal.aborted) {
        setStatus("error");
      }
    }
    controllerRef.current = null;
  }

  return (
    <div className="shrink-0">
      <Button
        type="button"
        size="xs"
        variant="default"
        aria-label={attachLabel}
        title={status === "error" ? gt("Could not attach this artifact.") : attachLabel}
        aria-busy={status === "loading"}
        disabled={status === "loading"}
        onClick={() => void attach()}
      >
        <PaperclipIcon aria-hidden />
        {gt("Attach")}
      </Button>
      {status === "error" ? (
        <span role="alert" className="sr-only">
          {gt("Could not attach this artifact.")}
        </span>
      ) : null}
    </div>
  );
}
