import type { EnvironmentId, OrgDecision } from "@t3tools/contracts";
import { Expand, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { uiText } from "../../i18n";
import { useWallArtifacts } from "../../useWallArtifacts";
import { artifactFileUrl } from "../../lib/artifactWallClient";
import { matchDraftPair } from "./matchDraftPair";

export function DraftPair({
  decision,
  environmentId,
  threadId,
  children,
  busy,
  onSelect,
  onOpenWork,
  onWrite,
  onSkip,
}: {
  decision: OrgDecision;
  environmentId: EnvironmentId;
  threadId: string;
  children: ReactNode;
  busy: boolean;
  onSelect: (id: string) => void;
  onOpenWork: (() => void) | null;
  onWrite: () => void;
  onSkip?: (() => void) | undefined;
}) {
  const collection = useWallArtifacts(environmentId, threadId);
  const ids = matchDraftPair(threadId, decision.options, collection.artifacts);
  const urls = ids?.map((id) => artifactFileUrl(environmentId, id));
  const [broken, setBroken] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  if (!ids || !urls || urls.some((url) => !url || url === broken) || collection.error)
    return children;
  return (
    <section
      data-draft-pair=""
      data-workdesk-decision-sheet={decision.id}
      aria-label={decision.question}
    >
      <div className="flex items-start gap-3">
        <strong className="flex-1 text-sm font-semibold">{decision.question}</strong>
        {onOpenWork && (
          <button type="button" data-workdesk-open-work="" onClick={onOpenWork}>
            {uiText("View conversation")} ›
          </button>
        )}
      </div>
      <div data-pair-images="">
        {decision.options.map((option, i) => (
          <div key={option.id}>
            <button
              type="button"
              aria-label={uiText("Preview {name}", { name: option.label })}
              onClick={() => {
                setZoom(i);
                dialog.current?.showModal();
              }}
            >
              <img
                alt={option.label}
                src={urls[i]!}
                onLoad={(e) => {
                  const el = e.currentTarget;
                  el.toggleAttribute(
                    "data-portrait",
                    el.naturalWidth / el.naturalHeight < 1.65 ||
                      el.naturalWidth / el.naturalHeight > 2.95,
                  );
                }}
                onError={() => setBroken(urls[i]!)}
              />
              <span>{option.label}</span>
              <Expand aria-hidden="true" />
            </button>
            {option.impact && <p>{option.impact}</p>}
          </div>
        ))}
      </div>
      {decision.evidence && (
        <details>
          <summary>{uiText("View acceptance evidence")}</summary>
          <p className="whitespace-pre-wrap">{decision.evidence}</p>
        </details>
      )}
      <div data-pair-actions="">
        <span>{decision.background}</span>
        {onSkip && (
          <button type="button" disabled={busy} data-workdesk-skip="" onClick={onSkip}>
            {uiText("Skip")}
          </button>
        )}
        <button type="button" onClick={onWrite} disabled={busy}>
          {uiText("Other")}
        </button>
        {decision.options.map((option) => (
          <button
            type="button"
            key={option.id}
            disabled={busy}
            data-pair-choose={option.id}
            data-primary={option.id === decision.recommendedOptionId || undefined}
            onClick={() => onSelect(option.id)}
          >
            {uiText("Choose {name}", { name: option.label })}
          </button>
        ))}
      </div>
      <dialog
        ref={dialog}
        aria-label={decision.options[zoom]?.label}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.stopPropagation();
        }}
      >
        <img src={urls[zoom]!} alt={decision.options[zoom]?.label} />
        <button type="button" aria-label={uiText("Close")} onClick={() => dialog.current?.close()}>
          <X />
        </button>
      </dialog>
    </section>
  );
}
