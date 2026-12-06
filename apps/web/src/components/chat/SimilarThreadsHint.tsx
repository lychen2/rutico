import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { THREAD_SEARCH_QUERY_MAX_LENGTH } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { HistoryIcon, XIcon } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { useGT } from "gt-react";

import { KubaiIcon } from "../ui/kubai-icon";

import {
  type ComposerThreadTarget,
  composerTargetKey,
  readComposerDraftPrompt,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { readThreadShell } from "../../state/entities";
import { useThreadSearch } from "../../state/queries";
import { buildThreadRouteParams } from "../../threadRoutes";

const dismissedDraftKeys = new Set<string>();
const MIN_HINT_QUERY_CHARS = 6;
const SIMILAR_HINT_DEBOUNCE_MS = 220;

function normalizeSimilarQuery(prompt: string): string {
  return prompt.trim().slice(0, THREAD_SEARCH_QUERY_MAX_LENGTH).trim();
}

export function resetSimilarThreadsHintDismissalsForTest() {
  dismissedDraftKeys.clear();
}

/**
 * Isolated draft-prompt subscriber that looks up lexically similar threads on the draft's owning
 * environment without subscribing ChatView or the message timeline to keystrokes.
 */
export const SimilarThreadsHint = memo(function SimilarThreadsHint({
  target,
  environmentId,
  currentThreadId,
  projectId,
}: {
  readonly target: ComposerThreadTarget;
  readonly environmentId: EnvironmentId;
  readonly currentThreadId: ThreadId | null;
  readonly projectId: ProjectId | null;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const draftKey = composerTargetKey(target);
  const [dismissed, setDismissed] = useState(() => dismissedDraftKeys.has(draftKey));
  const [prompt, setPrompt] = useState(() =>
    dismissedDraftKeys.has(draftKey) ? "" : (readComposerDraftPrompt(target) ?? ""),
  );
  const [debouncedQuery, setDebouncedQuery] = useState("");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes only this hint leaf to the draft store so ChatView and the timeline never re-render on keystrokes
  useEffect(() => {
    if (dismissed) return;
    setPrompt(readComposerDraftPrompt(target) ?? "");
    return useComposerDraftStore.subscribe(() => {
      const next = readComposerDraftPrompt(target) ?? "";
      setPrompt((current) => (current === next ? current : next));
    });
  }, [target, dismissed]);

  const normalizedQuery = dismissed ? "" : normalizeSimilarQuery(prompt);
  const candidateQuery = normalizedQuery.length >= MIN_HINT_QUERY_CHARS ? normalizedQuery : "";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- defers initial and keystroke search queries so thread switches never burst RPCs synchronously on mount
  useEffect(() => {
    if (candidateQuery === "") {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(candidateQuery);
    }, SIMILAR_HINT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [candidateQuery]);

  const activeQuery = candidateQuery === "" ? "" : debouncedQuery;
  const environmentIds = [environmentId] as const;
  const searchScope =
    projectId === null ? {} : { projectIdsByEnvironment: { [environmentId]: [projectId] } };
  const search = useThreadSearch(environmentIds, activeQuery, searchScope);

  if (dismissed || activeQuery === "" || search.failed || search.query !== activeQuery) {
    return null;
  }

  const hits = search.matches
    .filter((match) => {
      if (match.environmentId !== environmentId) return false;
      if (currentThreadId !== null && match.threadId === currentThreadId) return false;
      const shell = readThreadShell(scopeThreadRef(match.environmentId, match.threadId));
      if (!shell) return false;
      if (projectId !== null && shell.projectId !== projectId) return false;
      return true;
    })
    .slice(0, 2);

  if (hits.length === 0) return null;

  const topHit = hits[0]!;
  const topShell = readThreadShell(scopeThreadRef(topHit.environmentId, topHit.threadId));
  if (!topShell) return null;

  return (
    <div
      data-similar-threads-hint
      role="region"
      aria-label={gt`Similar past threads`}
      className="mx-auto mb-1.5 flex w-full max-w-3xl items-center justify-between gap-2 rounded-xl border border-dashed border-kawaii-lavender/45 bg-linear-to-r from-kawaii-lavender/12 via-kawaii-pink/10 to-transparent px-3 py-1.5 text-xs transition-[opacity,transform] duration-180 ease-(--spring-snappy) starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <KubaiIcon motion="history">
          <HistoryIcon className="size-3.5 shrink-0 text-kawaii-pink" aria-hidden />
        </KubaiIcon>
        <span className="shrink-0 text-muted-foreground">{gt`Similar thread:`}</span>
        <span
          key={topHit.threadId}
          data-similar-thread-title="true"
          className="min-w-0 truncate font-medium text-foreground"
        >
          {topShell.title}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          data-similar-thread-open={topHit.threadId}
          className="rounded-full border border-kawaii-lavender/45 bg-background/70 px-2.5 py-0.5 text-2xs font-medium text-foreground transition-colors hover:border-kawaii-pink/60 hover:bg-kawaii-pink/12 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => {
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(scopeThreadRef(topHit.environmentId, topHit.threadId)),
            });
          }}
        >
          {gt`Open`}
        </button>
        <button
          type="button"
          aria-label={gt`Dismiss similar thread suggestion`}
          className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => {
            dismissedDraftKeys.add(draftKey);
            setDismissed(true);
          }}
        >
          <XIcon className="size-3" aria-hidden />
        </button>
      </div>
    </div>
  );
});
