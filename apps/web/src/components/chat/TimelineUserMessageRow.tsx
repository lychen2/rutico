import { isDispatchPrompt } from "../organization/orgLogic";
import { useOrgThreadContext } from "../organization/OrgThread";
import { copySnapshot as copySnapshotToClipboard } from "./copySnapshot";
import { InlineAudioPreview } from "../files/InlineAudioPreview";
import { filePreviewKind } from "@t3tools/shared/filePreview";
import type { MarkdownExtensions } from "~/markdown/wordsHast";
import { part, plural, T, useGT, useLocale, useMessages, Var } from "gt-react";
import { findRevealRef } from "./markdownFindContext";
import {
  type EnvironmentId,
  isThreadMoveMessage,
  type MessageId,
  type ScheduledTaskId,
  type ServerProviderSkill,
  ThreadId,
} from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  resolveUserMessagePresentation,
  splitUserMessageFileQuotes,
} from "@t3tools/client-runtime/user-message";
import { Link } from "@tanstack/react-router";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironment, useEnvironmentMachines } from "../../state/environments";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import { memo, use, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { getSpringWaapiTiming, prefersReducedMotion } from "~/lib/motion/springs";
import { observeVisibleAnimation } from "~/lib/visibleAnimation";
import { consumeUserMessageLaunchOrigin, userMessageLaunchKey } from "./optimisticUserMessages";
import {
  createMessageAttachmentPreviewProjector,
  selectMessageImageResources,
} from "../../session-logic";
import {
  type ChatFileAttachment,
  isFileAttachment,
  isImageAttachment,
  isVideoAttachment,
} from "../../types";
import ChatMarkdown from "../ChatMarkdown";
import {
  ArrowRightIcon,
  CalendarClockIcon,
  ChevronDownIcon,
  DownloadIcon,
  EyeIcon,
  type LucideIcon,
  MessagesSquareIcon,
  MonitorUpIcon,
  Redo2Icon,
  PencilIcon,
  LinkIcon,
} from "lucide-react";
import { Button, InlineButton } from "../ui/button";
import { TimelineSystemDivider } from "./TimelineSystemDivider";
import { FreshSessionRow, ModelSwitchRow } from "./V2LifecycleRow";
import { useAssetUrlRefresh, useAssetUrls, useAssetUrlState } from "../../assets/assetUrls";
import { AttachmentImage } from "../media/AttachmentImage";
import { MediaVideoPlayer } from "../media/MediaVideoPlayer";
import {
  buildAttachmentVideoAsset,
  buildAttachmentVideoPreview,
  buildExpandedImagePreview,
  capturePreviewSourceRect,
} from "./ExpandedImagePreview";
import {
  SNAP_SHOT_ATTACHMENT_FRAME_CLASS,
  SnapShotAttachmentDetails,
} from "./SnapShotAttachmentDetails";
import { GuestMessageName, guestBubbleClassName } from "./guestMessageStyle";
import { MessageCopyButton } from "./MessageCopyButton";
import { promptLinkFor } from "../promptLinks/copyPromptLink";
import { PierreEntryIcon } from "./PierreEntryIcon";
import { formatBytes } from "../../lib/formatBytes";
import {
  asKnownContextRecord,
  resolveUserMessageContext,
  selectedMessageContextFragment,
} from "~/lib/composerContextRecords";
import {
  collectComposerContextReferences,
  formatComposerContextReference,
} from "@t3tools/shared/composerContextReferences";
import {
  COMPOSER_CONTEXT_CLIPBOARD_MIME,
  encodeComposerContextClipboardHtml,
  encodeComposerContextFragment,
} from "@t3tools/shared/composerContextClipboard";
import { chatMarkdownClipboardPayload } from "../../markdown-clipboard";
import type { ChatMarkdownContextReference } from "../ChatMarkdown";
import { cn } from "~/lib/utils";
import { markdownProseDirection } from "~/textDirection";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "../../timestampFormat";
import { WorkflowOpeningBlock } from "./WorkflowOpeningBlock";
import { useTallEnoughToFold } from "./useTallEnoughToFold";
import { TimelineRowCtx, TimelineRowActivityCtx, type TimelineRow } from "./timelineRowContext";
import {
  MESSAGE_HEADING_LEVEL,
  MessageAuthorHeading,
  TimelineRowTimestamp,
} from "./TimelineRowParts";
import { UserMessageContextReferenceChip } from "./UserMessageContextChips";
import {
  resolvePreviewAnnotationImage,
  userMessageFileLabel,
} from "./TimelineUserMessageRow.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

// Drawn inside the media so dark screenshots keep an edge on the dark background.
const MEDIA_EDGE_CLASS_NAME =
  "relative after:pointer-events-none after:absolute after:inset-0 after:z-10 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/9 dark:after:ring-white/12";

const BUBBLE_CHIP_CLASS_NAME =
  "[&_[data-slot=context-chip]]:[--context-chip-message-ink:var(--context-chip-message)]";

function UserFileCard({
  file,
  copyMarkdown,
  className,
}: {
  readonly file: ChatFileAttachment;
  readonly copyMarkdown: string | undefined;
  readonly className?: string | undefined;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const m = useMessages();
  const pastedText = file.source?._tag === "pasted-text";
  const label = userMessageFileLabel(file, m);
  const extension =
    /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1]?.toUpperCase() ??
    gt({ context: "file type badge when the name has no extension" })`File`;
  const identity = (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background/60">
        <PierreEntryIcon pathValue={file.name} kind="file" theme={ctx.resolvedTheme} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium group-hover/file:underline">
          {label}
        </span>
        <span className="block text-xs text-muted-foreground tabular-nums">
          {file.downloadable === false ? (
            <T>Sending…</T>
          ) : (
            <>
              {!pastedText && `${extension} · `}
              {formatBytes(file.sizeBytes)}
            </>
          )}
        </span>
      </span>
    </>
  );
  return (
    <div
      data-markdown-copy={copyMarkdown}
      className={cn(
        "flex w-64 max-w-full items-center gap-1 rounded-2xl border border-foreground/[0.06] bg-message py-2 ps-2 pe-1 text-message-foreground transition-[border-color,transform,box-shadow] duration-150 ease-out motion-reduce:transition-none dark:border-white/[0.08]",
        file.downloadable !== false &&
          "any-hover:border-foreground/[0.12] any-hover:shadow-xs motion-safe:any-hover:-translate-y-px dark:any-hover:border-white/[0.14]",
        className,
      )}
    >
      {file.downloadable === false ? (
        <>
          <div className="flex min-w-0 flex-1 items-center gap-3">{identity}</div>
          <Button size="icon-xs" variant="ghost-muted" disabled aria-label={gt`Sending attachment`}>
            <DownloadIcon />
          </Button>
        </>
      ) : (
        <>
          <button
            type="button"
            aria-label={gt`Preview ${{ label }}`}
            onClick={() => ctx.onFileOpen(file)}
            className="group/file focus-visible:ring-ring/70 flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none"
          >
            {identity}
          </button>
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Download ${{ label }}`}
                onClick={() => ctx.onFileDownload(file)}
              />
            }
            label={
              <>
                <T>
                  Download <Var>{label}</Var>
                </T>
              </>
            }
          >
            <DownloadIcon />
          </SharedTooltipTrigger>
        </>
      )}
    </div>
  );
}

// Past this many, a message shows one fewer and folds the rest behind a toggle.
const USER_FILE_CARDS_FOLD_AT = 4;

function UserFileCards({
  files,
  copyMarkdownFor,
  lastCardClassName,
}: {
  readonly files: ReadonlyArray<ChatFileAttachment>;
  readonly copyMarkdownFor: (file: ChatFileAttachment) => string | undefined;
  readonly lastCardClassName?: string | undefined;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const foldable = files.length > USER_FILE_CARDS_FOLD_AT;
  const shown = foldable && !expanded ? files.slice(0, USER_FILE_CARDS_FOLD_AT - 1) : files;
  const hiddenCount = files.length - shown.length;
  return (
    <>
      {shown.map((file, index) => (
        <UserFileCard
          key={file.id}
          file={file}
          copyMarkdown={copyMarkdownFor(file)}
          className={index === shown.length - 1 && !foldable ? lastCardClassName : undefined}
        />
      ))}
      {foldable ? (
        <Button
          type="button"
          size="xs"
          variant="ghost-muted"
          aria-expanded={expanded}
          data-scroll-anchor-ignore
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded
            ? gt`Show less`
            : gt`${plural(
                { count: hiddenCount },
                {
                  one: part`Show ${{ count: hiddenCount }} more`,
                  other: part`Show ${{ count: hiddenCount }} more`,
                },
              )}`}
        </Button>
      ) : null}
    </>
  );
}

function UserVideoAttachment({
  file,
  standalone = false,
  cornerClassName,
}: {
  readonly file: ChatFileAttachment;
  readonly standalone?: boolean;
  readonly cornerClassName?: string | undefined;
}) {
  const ctx = use(TimelineRowCtx);
  // Row updates rebuild attachment objects, so the asset follows only the
  // fields it reads.
  const { downloadable, id, mimeType, name } = file;
  const environmentId = ctx.activeThreadEnvironmentId;
  const asset =
    downloadable === false
      ? null
      : buildAttachmentVideoAsset(environmentId, { id, mimeType, name });
  const resource = asset?.resource ?? null;
  const assetUrl = useAssetUrlState(ctx.activeThreadEnvironmentId, resource);
  const refreshAssetUrl = useAssetUrlRefresh(ctx.activeThreadEnvironmentId, resource);
  const src = assetUrl._tag === "Success" ? assetUrl.url : (file.previewUrl ?? null);

  if (asset === null && src === null) {
    return (
      <div
        className={cn(
          "flex aspect-[4/3] w-full items-center justify-center bg-black px-2 py-3 text-center text-2xs text-white/70",
          standalone
            ? cn(MEDIA_EDGE_CLASS_NAME, "rounded-2xl", cornerClassName)
            : "rounded-lg border border-border/80",
        )}
      >
        {file.name}
      </div>
    );
  }

  const player = (
    <MediaVideoPlayer
      src={src}
      sourceFailed={
        file.previewUrl === undefined && resource !== null && assetUrl._tag === "Failure"
      }
      label={file.name}
      preload="visible"
      onOpen={() => {
        const preview = buildAttachmentVideoPreview(ctx.activeThreadEnvironmentId, file);
        if (preview) ctx.onImageExpand(preview);
      }}
      className="block aspect-[4/3] w-full"
      videoClassName={cn(
        "aspect-auto size-full",
        !standalone && "rounded-lg border border-border/80",
      )}
      stateClassName={cn(
        "aspect-auto min-h-full bg-black text-white",
        !standalone && "rounded-lg border border-border/80",
      )}
      onRetry={asset ? refreshAssetUrl : undefined}
      actionsSource={asset ? { kind: "video", name: file.name, src, asset } : undefined}
    />
  );
  return standalone ? (
    <div className={cn(MEDIA_EDGE_CLASS_NAME, "overflow-hidden rounded-2xl", cornerClassName)}>
      {player}
    </div>
  ) : (
    player
  );
}

export function UserMessageRow({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const ctx = use(TimelineRowCtx);
  const item = row.projectedItem?.item;
  const modelSwitch = item?.type === "user_message" ? item.modelSwitch : undefined;
  return (
    <>
      {item?.type === "user_message" && item.freshContext ? <FreshSessionRow /> : null}
      {modelSwitch ? (
        <ModelSwitchRow environmentId={ctx.activeThreadEnvironmentId} modelSwitch={modelSwitch} />
      ) : null}
      <UserMessageContent row={row} />
    </>
  );
}

function UserMessageContent({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const ctx = use(TimelineRowCtx);
  const org = useOrgThreadContext(ctx.threadRef?.threadId ?? null);
  const presentation = resolveUserMessagePresentation(row.message);
  if (
    !row.message.assistantProfile &&
    org.context &&
    presentation.attribution !== "automation" &&
    isDispatchPrompt(presentation.text, org.context)
  ) {
    return <OrgDispatchMessageRow row={row} goal={org.context.goal} />;
  }
  return ctx.workflowOpening?.messageId === row.message.id ? (
    <WorkflowOpeningBlock
      opening={ctx.workflowOpening}
      environmentId={ctx.activeThreadEnvironmentId}
      onOpenThread={(threadId, intent) =>
        ctx.onOpenThread(ThreadId.make(threadId), undefined, intent)
      }
    />
  ) : isThreadMoveMessage(row.message) ? (
    <ThreadMovedRow
      fromEnvironmentId={row.message.linkedSender?.environmentId ?? null}
      toEnvironmentId={ctx.activeThreadEnvironmentId}
    />
  ) : resolveUserMessagePresentation(row.message).attribution === "automation" ? (
    <AutomationMessageRow row={row} />
  ) : (
    <UserTimelineRow row={row} />
  );
}

/**
 * Where a thread that moved from another machine picks up; what is above it happened there.
 * Drawn as a context handoff is, with the two machines in place of the two models.
 */
function ThreadMovedRow(props: {
  readonly fromEnvironmentId: EnvironmentId | null;
  readonly toEnvironmentId: EnvironmentId;
}) {
  const gt = useGT();
  const machines = useEnvironmentMachines();
  const from = useEnvironment(props.fromEnvironmentId);
  const to = useEnvironment(props.toEnvironmentId);
  const endpoint = (environment: NonNullable<typeof from>) => (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <EnvironmentMachineIcon
        kind={machines.get(environment.environmentId) ?? "server"}
        className="size-3 shrink-0"
      />
      <span className="truncate font-medium">{environment.label}</span>
    </span>
  );
  const arrives = to !== null && to.environmentId !== from?.environmentId ? to : null;
  return (
    <TimelineSystemDivider
      icon={MonitorUpIcon}
      // A read-only view has no environment of its own to name as the destination.
      label={from !== null && arrives === null ? gt`Thread moved from` : gt`Thread moved`}
      showDetailSeparator={false}
      detail={
        <span className="inline-flex min-w-0 flex-wrap items-center justify-center gap-1.5">
          {from === null ? gt`from another machine` : endpoint(from)}
          {arrives !== null ? (
            <>
              <ArrowRightIcon aria-hidden="true" className="size-3 shrink-0" />
              {endpoint(arrives)}
            </>
          ) : null}
        </span>
      }
    />
  );
}

/** Automation prompts are long, repeated runbooks; a folded bubble keeps them out of the way. */
/**
 * A Bot's dispatch prompt carries its header, rules, memory and authority. The thread shows the
 * goal in one line and folds the rest behind 「点开查看」.
 */
function OrgDispatchMessageRow({
  row,
  goal,
}: {
  row: Extract<TimelineRow, { kind: "message" }>;
  goal: string;
}) {
  const ctx = use(TimelineRowCtx);
  const [expanded, setExpanded] = useState(false);
  const { text } = resolveUserMessagePresentation(row.message);
  const gt = useGT();
  const zh = useLocale().startsWith("zh");
  const dispatch = zh
    ? "派发 · 已附带准则、记忆和授权"
    : gt`Assignment with rules, memory and permissions`;
  const action = zh ? (expanded ? "点此收起" : "点开查看") : expanded ? gt`Hide` : gt`View`;
  const firstLine = goal.trim().split(/\r?\n/, 1)[0] ?? "";
  return (
    <div className="group flex flex-col items-end gap-1" data-org-dispatch-message="">
      <div
        className={cn(
          "min-w-0 max-w-[80%] rounded-2xl bg-message text-message-foreground",
          BUBBLE_CHIP_CLASS_NAME,
          expanded && "w-full",
        )}
        data-user-message-bubble=""
      >
        <button
          type="button"
          aria-expanded={expanded}
          data-scroll-anchor-ignore
          onClick={() => setExpanded((value) => !value)}
          className="flex w-full cursor-pointer flex-col items-start gap-0.5 px-3.5 py-2.5 text-left"
        >
          <span className="line-clamp-1 text-sm">{firstLine}…</span>
          <span className="text-xs text-muted-foreground">
            {dispatch} · {action}
          </span>
        </button>
        {expanded || ctx.findActive ? (
          <div
            hidden={!expanded}
            className={cn("px-3 pb-3", !ctx.findActive && "max-h-96 overflow-auto")}
            data-thread-find-text="true"
          >
            <UserMessageBody text={text} skills={ctx.skills} markdownCwd={ctx.markdownCwd} />
          </div>
        ) : null}
      </div>
      <UserMessageProjectedStatus row={row} />
    </div>
  );
}

function AssistantProfileDisclosure({
  profile,
}: {
  profile: NonNullable<Extract<TimelineRow, { kind: "message" }>["message"]["assistantProfile"]>;
}) {
  const zh = useLocale().startsWith("zh");
  const [expanded, setExpanded] = useState(false);
  const gt = useGT();
  const disclosure = zh
    ? `已附带${profile.name}的设定`
    : gt`Settings attached for ${{ name: profile.name }}`;
  const action = zh ? (expanded ? "点此收起" : "点开查看") : expanded ? gt`Hide` : gt`View`;
  const fields = [
    [zh ? "职责" : "Responsibilities", profile.role],
    [zh ? "做事方式" : "Working style", profile.soul],
    [zh ? "记忆" : "Memory", profile.memory],
    [zh ? "授权" : "Permissions", profile.authority],
  ] as const;
  return (
    <>
      <button
        type="button"
        aria-expanded={expanded}
        data-scroll-anchor-ignore
        onClick={() => setExpanded((value) => !value)}
        className="flex w-full cursor-pointer flex-col items-start gap-0.5 py-2.5 text-left"
      >
        <span className="text-xs text-muted-foreground">
          {disclosure} · {action}
        </span>
      </button>
      {expanded &&
        fields.map(([label, value]) =>
          value.trim() ? (
            <div key={label} className="whitespace-pre-wrap text-sm">
              {label}
              {zh ? "：" : ": "}
              {value}
            </div>
          ) : null,
        )}
    </>
  );
}

function AutomationMessageRow({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const revealRef = findRevealRef(() => setExpanded(true));
  const { text, scheduledTaskId } = resolveUserMessagePresentation(row.message);
  const summary =
    useScheduledTaskTitle(ctx.activeThreadEnvironmentId, scheduledTaskId) ??
    text.trim().split(/\r?\n/, 1)[0] ??
    "";

  const revertTurnCount = row.revertTurnCount;
  const promptLink = promptLinkFor(text);
  // Find reads the DOM, so a folded prompt stays mounted but hidden while find is open.
  const bodyMounted = expanded || ctx.findActive;

  return (
    <div className="group flex flex-col items-end gap-1" data-user-message-attribution="automation">
      {row.message.inputIntent === "steer" ||
      row.message.inputIntent === "promoted_queued_to_steer" ? (
        <UserMessageIntentMarker
          intent={row.message.inputIntent}
          unread={row.projectedItem?.item.status === "pending"}
        />
      ) : null}
      <div
        className={cn(
          "min-w-0 max-w-[80%] rounded-2xl bg-message text-message-foreground",
          BUBBLE_CHIP_CLASS_NAME,
          expanded && "w-full",
        )}
        data-user-message-bubble=""
        data-user-message-state={row.message.runId === null ? "launching" : "settled"}
        data-rewind-target={ctx.revertPreviewMessageId === row.message.id ? "true" : undefined}
      >
        <MessageAuthorHeading>{gt`Automation`}</MessageAuthorHeading>
        <FoldedMessageHeader
          icon={CalendarClockIcon}
          label={gt`Automation`}
          fitLabel
          summary={summary}
          expanded={expanded}
          onToggle={() => setExpanded((value) => !value)}
        />
        {bodyMounted ? (
          // `beforematch` does not bubble, so the reveal listener sits on the hidden fold itself.
          <div
            ref={revealRef}
            hidden={!expanded}
            className={cn("px-3 pb-3", !ctx.findActive && "max-h-96 overflow-auto")}
            data-thread-find-text="true"
          >
            <UserMessageBody text={text} skills={ctx.skills} markdownCwd={ctx.markdownCwd} />
          </div>
        ) : null}
      </div>
      <UserMessageProjectedStatus row={row} />
      {expanded ? (
        <div className="flex w-full max-w-[80%] items-center justify-end pe-1 text-xs tabular-nums opacity-0 transition-opacity duration-200 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover:opacity-100">
          <div className="flex shrink-0 items-center gap-2">
            {scheduledTaskId ? (
              <Link
                to="/settings/scheduled-tasks"
                search={{ environmentId: ctx.activeThreadEnvironmentId, taskId: scheduledTaskId }}
                className="rounded-sm text-xs text-muted-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <T>Open automation</T>
              </Link>
            ) : null}
            <TimelineRowTimestamp
              createdAt={row.message.createdAt}
              timestampFormat={ctx.timestampFormat}
              alwaysVisible
            />
            <div className="flex items-center gap-0.5">
              {typeof revertTurnCount === "number" && (
                <RevertUserMessageButton turnCount={revertTurnCount} messageId={row.message.id} />
              )}
              <MessageCopyButton text={text} variant="ghost" />
              {promptLink !== null && (
                <MessageCopyButton
                  text={promptLink}
                  label={gt`Copy prompt link`}
                  icon={LinkIcon}
                  variant="ghost"
                />
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function useScheduledTaskTitle(
  environmentId: EnvironmentId,
  scheduledTaskId: ScheduledTaskId | undefined,
): string | undefined {
  const tasksQuery = useEnvironmentQuery(
    scheduledTaskId ? serverEnvironment.scheduledTasksLive({ environmentId, input: {} }) : null,
  );
  return tasksQuery.data?.tasks.find((task) => task.id === scheduledTaskId)?.title;
}

export function FoldedMessageHeader(props: {
  icon: LucideIcon;
  label: string;
  /** A generic label (not a thread title) never truncates, whatever its length in the UI language. */
  fitLabel?: boolean;
  summary: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const Icon = props.icon;
  return (
    <button
      type="button"
      aria-expanded={props.expanded}
      data-scroll-anchor-ignore
      onClick={props.onToggle}
      className="group/fold flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-2xl px-3 py-2 text-left text-sm transition-colors duration-150 ease-out any-hover:bg-foreground/[0.04] focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none"
    >
      <Icon className="size-4 shrink-0 stroke-2 text-muted-foreground" />
      <span
        className={cn(
          "shrink-0 text-muted-foreground",
          props.fitLabel !== true && "max-w-1/2 truncate",
        )}
      >
        {props.label}
      </span>
      {/* Mentioned macOS paths can be NFD; compose them like the chips in the body. */}
      <span className="min-w-0 flex-1 truncate">{props.summary.normalize("NFC")}</span>
      <ChevronDownIcon
        className={cn(
          "size-3.5 shrink-0 text-muted-foreground transition-[transform,color] duration-200 ease-(--ease-drawer) group-hover/fold:text-foreground motion-reduce:transition-none",
          props.expanded && "rotate-180",
        )}
      />
    </button>
  );
}

function UserMessageProjectedStatus({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const status = row.projectedItem?.item.status;
  if (
    status === undefined ||
    status === "completed" ||
    status === "pending" ||
    status === "waiting"
  )
    return null;
  return (
    <div className="me-1 flex items-center gap-1.5">
      <span className="rounded-full border border-destructive/25 bg-destructive/8 px-1.5 py-0.5 text-3xs font-medium text-destructive">
        {status}
      </span>
    </div>
  );
}

function UserTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const m = useMessages();
  const { onImageExpand, onFileOpen } = ctx;
  const coarsePointer = useMediaQuery({ pointer: "coarse" });
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const launchAnimationRef = useRef<Animation | null>(null);
  const launchIdentityKey = userMessageLaunchKey(ctx.routeThreadKey, row.message.id);
  const isOptimisticLaunching = row.message.runId === null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- consumes one-shot FLIP launch rect keyed by stable thread+message ID and cancels on LegendList container recycle
  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    launchAnimationRef.current?.cancel();
    launchAnimationRef.current = null;
    if (!bubble) return;
    bubble.style.transform = "";
    delete bubble.dataset.userMessageFlip;

    const originRect = consumeUserMessageLaunchOrigin(launchIdentityKey);
    if (!originRect || prefersReducedMotion() || typeof bubble.animate !== "function") return;

    const targetRect = bubble.getBoundingClientRect();
    const rawDx =
      originRect.left + originRect.width * 0.5 - (targetRect.left + targetRect.width * 0.5);
    const rawDy = originRect.top - targetRect.top;
    const dx = Math.max(-44, Math.min(44, rawDx));
    const dy = Math.max(10, Math.min(240, rawDy));
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

    bubble.dataset.userMessageFlip = "active";
    const timing = getSpringWaapiTiming("spatial");
    const animation = bubble.animate(
      [
        {
          opacity: 0.72,
          transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(0.95)`,
        },
        {
          opacity: 1,
          transform: "translate3d(0, 0, 0) scale(1)",
        },
      ],
      {
        duration: 280,
        easing: timing.easing,
      },
    );
    launchAnimationRef.current = animation;
    const clear = () => {
      delete bubble.dataset.userMessageFlip;
      if (launchAnimationRef.current === animation) {
        launchAnimationRef.current = null;
      }
    };
    animation.addEventListener("finish", clear, { once: true });
    return () => {
      animation.cancel();
      clear();
    };
  }, [launchIdentityKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds offscreen animation gating for optimistic sending sheen while message awaits server ack
  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!bubble || !isOptimisticLaunching) return;
    return observeVisibleAnimation(bubble);
  }, [isOptimisticLaunching]);
  // A linked environment's agent sent it from a thread there.
  const senderRef =
    row.message.linkedSender ??
    (row.message.senderThreadId === undefined
      ? null
      : scopeThreadRef(ctx.activeThreadEnvironmentId, row.message.senderThreadId));
  const resources = selectMessageImageResources(row.message.attachments);
  const previewUrls = useAssetUrls(ctx.activeThreadEnvironmentId, resources);
  const [projectPreviews] = useState(createMessageAttachmentPreviewProjector);
  const previewUrlsById = new Map(
    resources.flatMap((resource, index) => {
      const url = previewUrls[index];
      return url ? [[resource.attachmentId, url] as const] : [];
    }),
  );
  const messageWithPreviews = projectPreviews(row.message, (attachment) =>
    previewUrlsById.get(attachment.id),
  );
  const userImages = (messageWithPreviews.attachments ?? []).filter(isImageAttachment);
  const userFiles = (row.message.attachments ?? []).filter(isFileAttachment);
  const userVideos = userFiles.filter(isVideoAttachment);
  const userAudio = userFiles.filter(
    (file) => file.downloadable !== false && filePreviewKind(file) === "audio",
  );
  const otherUserFiles = userFiles.filter(
    (file) => !isVideoAttachment(file) && !userAudio.includes(file),
  );
  const unknownAttachments = (row.message.attachments ?? []).filter(
    (attachment) => !isImageAttachment(attachment) && !isFileAttachment(attachment),
  );
  const userMessage = resolveUserMessagePresentation(row.message);
  // Messages from other agents fold to one line so the user's own messages stay easy to find.
  const folded = userMessage.attribution === "agent";
  const [expanded, setExpanded] = useState(false);
  const revealFoldRef = findRevealRef(() => setExpanded(true));
  const senderShell = useQuietThreadShell(folded ? senderRef : null);
  const senderTitle = senderShell?.title.trim() || row.message.linkedSender?.title.trim();
  const senderLabel =
    senderTitle || gt({ context: "sender of a message from another agent" })`Agent`;
  // Only an environment this client is connected to can open the sender's thread there.
  const linkedSenderEnvironment = useEnvironment(row.message.linkedSender?.environmentId ?? null);
  const canOpenSender =
    senderRef !== null &&
    (row.message.linkedSender === undefined || linkedSenderEnvironment !== null);
  const resolvedContext = resolveUserMessageContext({ ...row.message, text: userMessage.text });
  const body = splitUserMessageFileQuotes(resolvedContext.text, resolvedContext.records);
  const annotationImages = new Map(
    resolvedContext.records.flatMap((candidate) => {
      const record = asKnownContextRecord(candidate);
      if (record?.kind !== "preview-annotation") return [];
      const image = resolvePreviewAnnotationImage({
        record,
        recordsById: resolvedContext.recordsById,
        userImages,
        legacy: row.message.context === undefined,
      });
      return image ? [[record.contextId, image] as const] : [];
    }),
  );
  const annotationScreenshotIds = new Set(
    Array.from(annotationImages.values(), (image) => image.id),
  );
  const isAnnotationScreenshot = (image: { readonly id: string }) =>
    annotationScreenshotIds.has(image.id);
  const revertTurnCount = row.revertTurnCount;
  const attachmentReferences = collectComposerContextReferences(resolvedContext.text).flatMap(
    (occurrence) => {
      const record = asKnownContextRecord(resolvedContext.recordsById.get(occurrence.contextId));
      return record?.kind === "file" || record?.kind === "image"
        ? [
            {
              attachmentId: record.attachmentId,
              contextId: occurrence.contextId,
              source: occurrence.source,
            },
          ]
        : [];
    },
  );
  const chippedAttachmentIds = new Set(
    attachmentReferences.map((reference) => reference.attachmentId),
  );
  const regularImages = userImages.filter((image) => !isAnnotationScreenshot(image));
  const unchippedFiles = otherUserFiles.filter((file) => !chippedAttachmentIds.has(file.id));
  // Images or videos sent without words show as media, not as a bubble around them.
  const mediaOnly =
    !folded &&
    userMessage.attribution !== "guest" &&
    resolvedContext.text.trim() === "" &&
    userAudio.length === 0 &&
    unchippedFiles.length === 0 &&
    unknownAttachments.length === 0 &&
    regularImages.length + userVideos.length > 0;
  // Media sent with words sits above the bubble as its own shape, like a chat app.
  const mediaAboveText =
    !folded &&
    userMessage.attribution !== "guest" &&
    !mediaOnly &&
    regularImages.length + userVideos.length > 0;
  const standaloneMedia = mediaOnly || mediaAboveText;
  // A lone image keeps its own shape; a 4:3 crop hides most of a wide screenshot.
  const loneImage = standaloneMedia && userVideos.length === 0 && regularImages.length === 1;
  // Several images share one rounded shape, split by hairlines.
  const collage =
    standaloneMedia &&
    userVideos.length === 0 &&
    regularImages.length > 1 &&
    regularImages.every((image) => image.source?.kind !== "snap-shot");
  // Corners that touch the bubble or a neighbouring message tighten, like the bubble's.
  const mediaCornerClassName = cn(
    row.groupedWithPrevious && "rounded-tr-md",
    (mediaAboveText || row.groupedWithNext) && "rounded-br-md",
  );
  // Files sent without words show as cards, not as a bubble around a name chip.
  const fileCardsOnly =
    !folded &&
    userMessage.attribution !== "guest" &&
    otherUserFiles.length > 0 &&
    regularImages.length + userVideos.length + userAudio.length + unknownAttachments.length === 0 &&
    replaceComposerContextReferences(resolvedContext.text, (reference) =>
      attachmentReferences.some(
        (attached) =>
          attached.contextId === reference.contextId &&
          otherUserFiles.some((file) => file.id === attached.attachmentId),
      )
        ? ""
        : reference.label,
    ).trim() === "";
  const audioOnly =
    !folded &&
    userMessage.attribution !== "guest" &&
    userAudio.length > 0 &&
    regularImages.length + userVideos.length + otherUserFiles.length + unknownAttachments.length ===
      0 &&
    replaceComposerContextReferences(resolvedContext.text, (reference) =>
      attachmentReferences.some(
        (attached) =>
          attached.contextId === reference.contextId &&
          userAudio.some((file) => file.id === attached.attachmentId),
      )
        ? ""
        : reference.label,
    ).trim() === "";
  // Files sent with words sit above the bubble as cards, as media does; the words keep their names.
  const filesAboveText =
    !folded &&
    userMessage.attribution !== "guest" &&
    !fileCardsOnly &&
    !audioOnly &&
    otherUserFiles.length > 0;
  const fileCopyMarkdown = (file: ChatFileAttachment) =>
    attachmentReferences.find((reference) => reference.attachmentId === file.id)?.source;
  const plainText = replaceComposerContextReferences(
    resolvedContext.text,
    (reference) => reference.label,
  );
  const promptLink = promptLinkFor(plainText);
  const foldSummary = folded
    ? composerFileLinksToPlainText(
        plainText
          .split(/\r?\n/)
          .find((line) => line.trim().length > 0)
          ?.trim() ?? "",
      ).trim()
    : "";
  const mediaCopyRecords = mediaOnly
    ? resolvedContext.records.flatMap((record) => {
        const known = asKnownContextRecord(record);
        return (known?.kind === "image" || known?.kind === "file") &&
          (regularImages.some((image) => image.id === known.attachmentId) ||
            userVideos.some((file) => file.id === known.attachmentId))
          ? [known]
          : [];
      })
    : [];
  const copyRecords = mediaOnly ? mediaCopyRecords : resolvedContext.records;
  const contextClipboardFragment =
    copyRecords.length === 0
      ? null
      : encodeComposerContextFragment({
          version: 1,
          source: {
            environmentId: ctx.activeThreadEnvironmentId,
            ...(ctx.threadRef ? { threadId: ctx.threadRef.threadId } : {}),
            messageId: row.message.id,
          },
          records: copyRecords,
        });
  const copyText =
    resolvedContext.text || mediaCopyRecords.map(formatComposerContextReference).join("\n");
  const copySnapshot = async (id: string) => {
    const image = userImages.find((candidate) => candidate.id === id);
    const record = resolvedContext.records
      .map(asKnownContextRecord)
      .find((candidate) => candidate?.kind === "image" && candidate.attachmentId === id);
    if (!image?.previewUrl || record?.kind !== "image")
      throw new Error(gt`Snapshot is no longer available.`);
    const fragment = encodeComposerContextFragment({
      version: 1,
      source: { environmentId: ctx.activeThreadEnvironmentId, messageId: row.message.id },
      records: [{ ...record, ...(image.source ? { source: image.source } : {}) }],
    });
    if (!fragment) throw new Error(gt`The snapshot is too large to copy.`);
    await copySnapshotToClipboard(
      image.previewUrl,
      formatComposerContextReference(record),
      fragment,
    );
  };
  const onBodyCopyCapture = (event: React.ClipboardEvent<HTMLDivElement>) => {
    if (resolvedContext.records.length === 0 || !event.clipboardData) return;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return;
    const copiedMarkdown: string[] = [];
    for (let index = 0; index < selection.rangeCount; index += 1) {
      const container = document.createElement("div");
      container.appendChild(selection.getRangeAt(index).cloneContents());
      // Diagram source is copied text, not authority to export context records.
      for (const element of container.querySelectorAll(
        "[data-markdown-copy]:not([data-markdown-mermaid])",
      )) {
        copiedMarkdown.push(element.getAttribute("data-markdown-copy") ?? "");
      }
    }
    const fragment = selectedMessageContextFragment({
      markdown: copiedMarkdown.join("\n"),
      records: resolvedContext.records,
      environmentId: ctx.activeThreadEnvironmentId,
      ...(ctx.threadRef ? { threadId: ctx.threadRef.threadId } : {}),
      messageId: row.message.id,
    });
    if (!fragment) return;
    // Claim the copy: without preventDefault the browser default overwrites the
    // custom MIME type. The default content must then be written back explicitly.
    const payload = chatMarkdownClipboardPayload(selection);
    event.preventDefault();
    event.clipboardData.setData("text/plain", payload?.text ?? selection.toString());
    if (payload) {
      event.clipboardData.setData(
        "text/html",
        encodeComposerContextClipboardHtml(payload.text, fragment, payload.html),
      );
    }
    event.clipboardData.setData(COMPOSER_CONTEXT_CLIPBOARD_MIME, fragment);
  };
  const renderContextReference = (reference: ChatMarkdownContextReference) => {
    const record = asKnownContextRecord(resolvedContext.recordsById.get(reference.contextId));
    if (record?.kind === "file" && userAudio.some((file) => file.id === record.attachmentId))
      return null;
    const annotationImage =
      record?.kind === "preview-annotation"
        ? (annotationImages.get(record.contextId) ?? null)
        : null;
    const attachment =
      record?.kind === "image"
        ? (userImages.find((image) => image.id === record.attachmentId) ?? null)
        : record?.kind === "file"
          ? (userFiles.find((file) => file.id === record.attachmentId) ?? null)
          : null;
    return (
      <span data-thread-find-ignore>
        <UserMessageContextReferenceChip
          reference={reference}
          record={record}
          annotationImage={annotationImage}
          attachment={attachment}
          onExpandImage={(image) => {
            const preview = buildExpandedImagePreview(userImages, image.id, copySnapshot);
            if (preview) onImageExpand(preview);
          }}
          onOpenFile={onFileOpen}
          onExpandVideo={(file) => {
            const preview = buildAttachmentVideoPreview(ctx.activeThreadEnvironmentId, file);
            if (preview) onImageExpand(preview);
          }}
        />
      </span>
    );
  };

  const mediaBlock =
    regularImages.length > 0 || userVideos.length > 0 ? (
      <div
        className={cn(
          "grid",
          !standaloneMedia
            ? "mb-2 max-w-[210px] grid-cols-2 gap-2"
            : loneImage
              ? "max-w-full"
              : collage
                ? cn(
                    MEDIA_EDGE_CLASS_NAME,
                    "w-80 max-w-full gap-px overflow-hidden rounded-2xl bg-black/9 dark:bg-white/12",
                    mediaCornerClassName,
                    regularImages.length === 2
                      ? "auto-rows-[12rem] grid-cols-2"
                      : regularImages.length === 3
                        ? "auto-rows-[calc(6rem-0.5px)] grid-cols-[3fr_2fr]"
                        : "auto-rows-[6rem] grid-cols-2",
                  )
                : regularImages.length + userVideos.length === 1
                  ? "w-80 max-w-full"
                  : "w-80 max-w-full grid-cols-2 gap-2",
        )}
      >
        {regularImages.map((image, index) => (
          <div
            key={image.id}
            className={cn(
              "bg-background/70",
              image.source?.kind === "snap-shot" && image.previewUrl
                ? cn(
                    "col-span-2",
                    standaloneMedia
                      ? cn(
                          MEDIA_EDGE_CLASS_NAME,
                          "min-h-16 justify-self-end overflow-hidden rounded-2xl",
                          loneImage && mediaCornerClassName,
                        )
                      : SNAP_SHOT_ATTACHMENT_FRAME_CLASS,
                  )
                : loneImage
                  ? cn(MEDIA_EDGE_CLASS_NAME, "overflow-hidden rounded-2xl", mediaCornerClassName)
                  : collage
                    ? cn(
                        "overflow-hidden bg-background",
                        regularImages.length === 3 && index === 0 && "row-span-2",
                        regularImages.length > 3 &&
                          regularImages.length % 2 === 1 &&
                          index === regularImages.length - 1 &&
                          "col-span-2",
                      )
                    : standaloneMedia
                      ? cn(MEDIA_EDGE_CLASS_NAME, "aspect-[4/3] overflow-hidden rounded-2xl")
                      : "aspect-[4/3] overflow-hidden rounded-lg border border-border/80",
            )}
          >
            {image.previewUrl ? (
              <button
                type="button"
                className="group/thumb block h-full w-full cursor-zoom-in"
                aria-label={gt`Preview ${{ label: image.name }}`}
                onClick={(event) => {
                  const preview = buildExpandedImagePreview(regularImages, image.id, copySnapshot);
                  if (!preview) return;
                  ctx.onImageExpand({
                    ...preview,
                    sourceRect: capturePreviewSourceRect(event.currentTarget),
                  });
                }}
              >
                {/* Isolate the thumbnail raster from nearby activity repaints in Chromium. */}
                <AttachmentImage
                  name={image.name}
                  mimeType={image.mimeType}
                  src={image.previewUrl}
                  alt={image.name}
                  decoding="async"
                  loading="lazy"
                  className={cn(
                    "block transform-gpu transition-transform duration-200 ease-out motion-reduce:transition-none [@media(hover:hover)]:motion-safe:group-hover/thumb:scale-[1.03]",
                    standaloneMedia && image.source?.kind === "snap-shot"
                      ? "h-auto max-h-48 w-auto min-w-24 max-w-full object-contain"
                      : loneImage
                        ? "h-48 w-auto min-w-24 max-w-full object-contain"
                        : "size-full object-cover",
                  )}
                />
              </button>
            ) : (
              <div
                className={cn(
                  "flex min-h-[72px] items-center justify-center px-2 py-3 text-center text-2xs text-muted-foreground/70",
                  loneImage && "h-48 w-64 max-w-full",
                  collage && "h-full",
                )}
              >
                {image.name}
              </div>
            )}
            {image.previewUrl && image.source?.kind === "snap-shot" ? (
              <SnapShotAttachmentDetails
                source={image.source}
                onCopySnapshot={() => copySnapshot(image.id)}
              />
            ) : null}
          </div>
        ))}
        {userVideos.map((file) => (
          <UserVideoAttachment
            key={file.id}
            file={file}
            standalone={standaloneMedia}
            cornerClassName={
              regularImages.length + userVideos.length === 1 ? mediaCornerClassName : undefined
            }
          />
        ))}
      </div>
    ) : null;

  // Touch shows actions all the time, and narrow lanes have no room beside the
  // bubble, so both keep the actions on their own line.
  const floatActions = row.groupedWithNext === true && !coarsePointer;
  const messageActions = (
    <div
      className={cn(
        "flex items-center justify-end gap-x-2 gap-y-0.5",
        floatActions ? "flex-wrap" : "shrink-0",
      )}
    >
      {folded && senderRef && canOpenSender ? (
        <InlineButton
          onClick={() => ctx.onOpenThread(senderRef.threadId, senderRef.environmentId)}
          tone="muted"
        >
          <T>Open thread</T>
        </InlineButton>
      ) : null}
      <SharedTooltipTrigger
        render={<p className="text-muted-foreground text-xs tabular-nums" />}
        label={formatChatTimestampTooltip(row.message.createdAt, ctx.timestampFormat, m)}
      >
        {formatDayAwareTimestamp(
          row.message.createdAt,
          ctx.timestampFormat,
          undefined,
          undefined,
          m,
        )}
      </SharedTooltipTrigger>
      <div className={cn("flex items-center gap-0.5", floatActions && "flex-wrap justify-end")}>
        {typeof revertTurnCount === "number" && (
          <RevertUserMessageButton turnCount={revertTurnCount} messageId={row.message.id} />
        )}
        {copyText && (
          <MessageCopyButton
            text={contextClipboardFragment ? copyText : plainText}
            {...(contextClipboardFragment
              ? {
                  extraFlavors: {
                    [COMPOSER_CONTEXT_CLIPBOARD_MIME]: contextClipboardFragment,
                  },
                }
              : {})}
            variant="ghost"
          />
        )}
        {promptLink !== null && (
          <MessageCopyButton
            text={promptLink}
            label={gt`Copy prompt link`}
            icon={LinkIcon}
            variant="ghost"
          />
        )}
      </div>
    </div>
  );
  return (
    <div
      className="group @container flex flex-col items-end gap-1"
      data-user-message-attribution={folded ? "agent" : undefined}
    >
      {userMessage.attribution === "t3code" ? (
        <p
          className="me-1 text-2xs text-muted-foreground/70"
          data-user-message-attribution="t3code"
        >
          <T>Sent by T3 Code</T>
        </p>
      ) : null}
      {/* The row's heading already names the guest for screen readers. */}
      {userMessage.guestName !== undefined ? (
        <div aria-hidden>
          <GuestMessageName name={userMessage.guestName} />
        </div>
      ) : null}
      {(row.message.inputIntent === "steer" ||
        row.message.inputIntent === "promoted_queued_to_steer") &&
      !row.continuesSteer ? (
        <UserMessageIntentMarker
          intent={row.message.inputIntent}
          unread={row.projectedItem?.item.status === "pending"}
        />
      ) : null}
      {mediaAboveText ? (
        <div className="flex max-w-[80%] justify-end">
          {/* The heading leads the media so screen readers reach it before the images. */}
          <MessageAuthorHeading>
            {gt({ context: "author of the user's own message" })`You`}
          </MessageAuthorHeading>
          {mediaBlock}
        </div>
      ) : null}
      {filesAboveText ? (
        <div
          className="flex max-w-[80%] flex-col items-end gap-1"
          onCopyCapture={onBodyCopyCapture}
        >
          {mediaAboveText ? null : (
            <MessageAuthorHeading>
              {gt({ context: "author of the user's own message" })`You`}
            </MessageAuthorHeading>
          )}
          <UserFileCards
            files={otherUserFiles}
            copyMarkdownFor={fileCopyMarkdown}
            lastCardClassName="rounded-br-md"
          />
        </div>
      ) : null}
      <div
        ref={bubbleRef}
        className={cn(
          "relative min-w-0 max-w-[80%] rounded-2xl text-message-foreground",
          (mediaAboveText || filesAboveText || row.groupedWithPrevious) && "rounded-tr-md",
          row.groupedWithNext && "rounded-br-md",
          BUBBLE_CHIP_CLASS_NAME,
          userMessage.attribution === "guest"
            ? guestBubbleClassName(false)
            : !mediaOnly && !fileCardsOnly && !audioOnly && "bg-message",
          !folded && !mediaOnly && !fileCardsOnly && !audioOnly && "p-3",
          folded && expanded && "w-full",
        )}
        data-user-message-bubble=""
        data-user-message-state={row.message.runId === null ? "launching" : "settled"}
        data-rewind-target={ctx.revertPreviewMessageId === row.message.id ? "true" : undefined}
      >
        {/* Outside the fold so a collapsed message still has a heading to navigate to. */}
        {mediaAboveText || filesAboveText ? null : (
          <MessageAuthorHeading>
            {folded
              ? senderLabel
              : userMessage.guestName === undefined
                ? gt({ context: "author of the user's own message" })`You`
                : gt`${{ name: userMessage.guestName }} (guest)`}
          </MessageAuthorHeading>
        )}
        {folded ? (
          <FoldedMessageHeader
            icon={MessagesSquareIcon}
            label={senderLabel}
            fitLabel={!senderTitle}
            summary={expanded && row.message.assistantProfile ? "" : foldSummary}
            expanded={expanded}
            onToggle={() => setExpanded((value) => !value)}
          />
        ) : null}
        {/* Find reads the DOM, so a folded message stays mounted but hidden while find is open. */}
        {!folded || expanded || ctx.findActive ? (
          <div
            ref={folded ? revealFoldRef : undefined}
            hidden={folded && !expanded}
            dir={markdownProseDirection(resolvedContext.text)}
            className={cn(
              folded && "px-3 pb-3",
              folded && !ctx.findActive && "max-h-96 overflow-auto",
            )}
          >
            {!mediaAboveText && mediaBlock}
            {userAudio.length > 0 ? (
              <div className={cn("flex max-w-full flex-col gap-1", !audioOnly && "mb-2")}>
                {userAudio.map((file) => (
                  <InlineAudioPreview
                    key={file.id}
                    name={file.name}
                    variant={audioOnly ? "bubble" : "chip"}
                    environmentId={ctx.activeThreadEnvironmentId}
                    resource={{
                      _tag: "attachment",
                      attachmentId: file.id,
                      fileName: file.name,
                      mimeType: file.mimeType,
                      disposition: "inline",
                    }}
                    onOpen={() => ctx.onFileOpen(file)}
                  />
                ))}
              </div>
            ) : null}
            {fileCardsOnly ? (
              <div className="flex flex-col items-end gap-1" onCopyCapture={onBodyCopyCapture}>
                <UserFileCards files={otherUserFiles} copyMarkdownFor={fileCopyMarkdown} />
              </div>
            ) : null}
            {!fileCardsOnly &&
            ((!filesAboveText && unchippedFiles.length > 0) || unknownAttachments.length > 0) ? (
              <div className="mb-2 flex flex-col gap-1">
                {(filesAboveText ? [] : unchippedFiles).map((file) => {
                  const pastedText = file.source?._tag === "pasted-text";
                  const label = userMessageFileLabel(file, m);
                  const fileIdentity = (
                    <>
                      <PierreEntryIcon
                        pathValue={file.name}
                        kind="file"
                        theme={ctx.resolvedTheme}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{label}</span>
                        {file.downloadable === false || pastedText ? (
                          <span className="block text-xs text-muted-foreground tabular-nums">
                            {file.downloadable === false ? (
                              <T>Sending…</T>
                            ) : (
                              formatBytes(file.sizeBytes)
                            )}
                          </span>
                        ) : null}
                      </span>
                    </>
                  );
                  if (file.downloadable !== false) {
                    return (
                      <div key={file.id} className="flex min-w-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={gt`Preview ${{ label }}`}
                          onClick={() => ctx.onFileOpen(file)}
                          className="focus-visible:ring-ring/70 flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md py-1 text-left text-sm hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none"
                        >
                          {fileIdentity}
                          <EyeIcon className="size-4 shrink-0" />
                        </button>
                        <SharedTooltipTrigger
                          render={
                            <Button
                              size="icon-xs"
                              variant="ghost-muted"
                              aria-label={gt`Download ${{ label }}`}
                              onClick={() => ctx.onFileDownload(file)}
                            />
                          }
                          label={
                            <>
                              <T>
                                Download <Var>{label}</Var>
                              </T>
                            </>
                          }
                        >
                          <DownloadIcon />
                        </SharedTooltipTrigger>
                      </div>
                    );
                  }

                  return (
                    <div key={file.id} className="flex min-w-0 items-center gap-2 py-1 text-sm">
                      {fileIdentity}
                    </div>
                  );
                })}
                {unknownAttachments.map((attachment) => (
                  <div key={attachment.id} className="flex min-w-0 items-center gap-2 py-1 text-sm">
                    <PierreEntryIcon
                      pathValue={attachment.name}
                      kind="file"
                      theme={ctx.resolvedTheme}
                    />
                    <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {fileCardsOnly || audioOnly ? null : (
              <div onCopyCapture={onBodyCopyCapture}>
                <CollapsibleUserMessageBody
                  text={body.text}
                  quotes={body.quotes}
                  renderContextReference={renderContextReference}
                  skills={ctx.skills}
                  markdownCwd={ctx.markdownCwd}
                  collapsible={!folded}
                />
              </div>
            )}
            {(!folded || expanded) && row.message.assistantProfile ? (
              <AssistantProfileDisclosure
                key={row.message.id}
                profile={row.message.assistantProfile}
              />
            ) : null}
          </div>
        ) : null}
        {floatActions ? (
          <div
            className={cn(
              "absolute end-full top-1/2 me-2 hidden w-max max-w-[calc(20cqw-0.5rem)] -translate-y-1/2 @min-[37rem]:flex",
              ACTIONS_REVEAL_CLASS_NAME,
            )}
          >
            {messageActions}
          </div>
        ) : null}
      </div>
      <UserMessageProjectedStatus row={row} />
      {!folded || expanded ? (
        <div
          className={cn(
            "flex w-full max-w-[80%] justify-end pe-1",
            floatActions && "@min-[37rem]:hidden",
            ACTIONS_REVEAL_CLASS_NAME,
          )}
        >
          {messageActions}
        </div>
      ) : null}
    </div>
  );
}

const ACTIONS_REVEAL_CLASS_NAME =
  "items-center text-xs tabular-nums opacity-0 transition-opacity duration-180 ease-out motion-reduce:transition-none pointer-coarse:opacity-100 focus-within:opacity-100 group-hover:opacity-100";

function UserMessageIntentMarker({
  intent,
  unread,
}: {
  readonly intent: "steer" | "promoted_queued_to_steer";
  readonly unread: boolean;
}) {
  const gt = useGT();
  return (
    <SharedTooltipTrigger
      render={
        <div
          className="me-1 flex items-center justify-end gap-1 text-xs leading-none text-muted-foreground"
          data-user-message-intent={intent}
        />
      }
      label={
        unread
          ? gt`Waiting for the agent to read this. It reads steers between steps, after a running command finishes.`
          : intent === "promoted_queued_to_steer"
            ? gt`Originally queued, then promoted to steer the active turn`
            : gt`Steered the active turn`
      }
    >
      <Redo2Icon aria-hidden="true" className="size-3" />
      {unread
        ? gt`Steer · waiting to be read`
        : gt({ context: "noun, a message that steers the running turn" })`Steer`}
    </SharedTooltipTrigger>
  );
}

function RevertUserMessageButton({
  turnCount,
  messageId,
}: {
  turnCount: number;
  messageId: MessageId;
}) {
  const ctx = use(TimelineRowCtx);
  const activity = use(TimelineRowActivityCtx);
  const gt = useGT();

  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={activity.isRevertingCheckpoint || activity.isWorking}
          onClick={() => ctx.onRevertToTurnCount(turnCount, messageId)}
          aria-label={gt`Edit from here`}
        />
      }
      label={
        <>
          <T>Edit from here</T>
        </>
      }
    >
      <PencilIcon className="size-3" />
    </SharedTooltipTrigger>
  );
}

const COLLAPSED_USER_MESSAGE_FADE_HEIGHT_REM = 1.75;

const COLLAPSED_USER_MESSAGE_FADE_MASK = `linear-gradient(to bottom, black calc(100% - ${COLLAPSED_USER_MESSAGE_FADE_HEIGHT_REM}rem), transparent)`;

const CollapsibleUserMessageBody = memo(function CollapsibleUserMessageBody(props: {
  text: string;
  quotes: ReturnType<typeof splitUserMessageFileQuotes>["quotes"];
  renderContextReference: (reference: ChatMarkdownContextReference) => ReactNode;
  skills: ReadonlyArray<ServerProviderSkill>;
  markdownCwd: string | undefined;
  collapsible?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const revealForFind = () => setExpanded(true);
  const revealRef = findRevealRef(revealForFind);
  const hasVisibleBody = props.text.trim().length > 0 || props.quotes.length > 0;
  const { ref: contentRef, tallEnough: canCollapse } = useTallEnoughToFold(
    props.collapsible !== false && hasVisibleBody,
  );
  const isCollapsed = canCollapse && !expanded;
  const showCollapseControl = canCollapse;

  return (
    <div>
      {hasVisibleBody ? (
        <div
          ref={revealRef}
          className={cn("relative", isCollapsed && "max-h-44 overflow-hidden")}
          data-user-message-body="true"
          data-thread-find-text="true"
          data-thread-find-fold={isCollapsed ? "" : undefined}
          data-user-message-collapsed={isCollapsed ? "true" : "false"}
          data-user-message-collapsible={canCollapse ? "true" : "false"}
          data-user-message-fade={isCollapsed ? "true" : "false"}
          style={
            isCollapsed
              ? {
                  WebkitMaskImage: COLLAPSED_USER_MESSAGE_FADE_MASK,
                  maskImage: COLLAPSED_USER_MESSAGE_FADE_MASK,
                }
              : undefined
          }
        >
          <div
            ref={contentRef}
            className={props.quotes.length ? "flex min-w-0 flex-col gap-2.5" : undefined}
          >
            <UserMessageBody
              text={props.text}
              renderContextReference={props.renderContextReference}
              skills={props.skills}
              markdownCwd={props.markdownCwd}
            />
            {props.quotes.map(({ record, start }) => (
              <div key={start} className="min-w-0">
                {props.renderContextReference(record)}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {showCollapseControl ? (
        <div className="mt-1.5 flex items-center justify-end gap-2" data-user-message-footer="true">
          {showCollapseControl ? (
            <Button
              type="button"
              size="xs"
              variant="ghost-muted"
              aria-expanded={expanded}
              data-scroll-anchor-ignore
              onClick={() => setExpanded((value) => !value)}
              className="-ml-1"
            >
              {expanded ? <T>Show less</T> : <T>Show full message</T>}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

const USER_MESSAGE_MARKDOWN: MarkdownExtensions = { userMessage: true, leadingWhitespace: true };

const UserMessageBody = memo(function UserMessageBody(props: {
  text: string;
  renderContextReference?: (reference: ChatMarkdownContextReference) => ReactNode;
  skills: ReadonlyArray<ServerProviderSkill>;
  markdownCwd: string | undefined;
}) {
  const ctx = use(TimelineRowCtx);
  if (props.text.length === 0) {
    return null;
  }
  return (
    <ChatMarkdown
      text={props.text}
      cwd={props.markdownCwd}
      threadRef={ctx.threadRef ?? undefined}
      skills={props.skills}
      className="text-message-foreground user-message-markdown"
      lineBreaks
      parseRawHtml={false}
      extensions={USER_MESSAGE_MARKDOWN}
      renderContextReference={props.renderContextReference}
      headingLevelOffset={MESSAGE_HEADING_LEVEL}
    />
  );
});
