import { useAtomValue } from "@effect/atom-react";
import type { PendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentThreadStructure } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThread } from "@t3tools/client-runtime/state/shell";
import {
  EMPTY_ENVIRONMENT_THREAD_STATE,
  type EnvironmentThreadState,
  type EnvironmentThreadStatus,
  type ThreadHistoryMeta,
} from "@t3tools/client-runtime/state/threads";
import type {
  EnvironmentId,
  OrchestrationV2ThreadProjection,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";

import { scopedThreadKey } from "../lib/scopedEntities";
import { environmentThreadDetails, environmentThreads, useEnvironmentThread } from "./threads";
import { useThreadSelection } from "./use-thread-selection";

const EMPTY_THREAD_PROJECTION_ATOM = Atom.make<EnvironmentThread | null>(null).pipe(
  Atom.withLabel("mobile-thread-projection:empty"),
);
const EMPTY_THREAD_STRUCTURE_ATOM = Atom.make<EnvironmentThreadStructure | null>(null).pipe(
  Atom.withLabel("mobile-thread-structure:empty"),
);
const EMPTY_VISIBLE_TURN_ITEMS_ATOM = Atom.make<
  OrchestrationV2ThreadProjection["visibleTurnItems"]
>(Object.freeze([])).pipe(Atom.withLabel("mobile-thread-visible-turn-items:empty"));
const EMPTY_ASSISTANT_MESSAGE_TEXT_ATOM = Atom.make<string | null>(null).pipe(
  Atom.withLabel("mobile-thread-assistant-message-text:empty"),
);

export interface ThreadDetailStatusSummary {
  readonly status: EnvironmentThreadStatus;
  readonly error: Option.Option<string>;
  readonly history: ThreadHistoryMeta;
  readonly hasData: boolean;
  readonly cacheRead: boolean;
}

const EMPTY_THREAD_DETAIL_STATUS: ThreadDetailStatusSummary = Object.freeze({
  status: EMPTY_ENVIRONMENT_THREAD_STATE.status,
  error: EMPTY_ENVIRONMENT_THREAD_STATE.error,
  history: EMPTY_ENVIRONMENT_THREAD_STATE.history,
  hasData: false,
  cacheRead: false,
});

const EMPTY_THREAD_DETAIL_STATUS_ATOM = Atom.make<ThreadDetailStatusSummary>(
  EMPTY_THREAD_DETAIL_STATUS,
).pipe(Atom.withLabel("mobile-thread-detail-status:empty"));

const threadDetailStatusAtomFamily = Atom.family((key: string) => {
  const separator = key.indexOf(":");
  const environmentId = key.slice(0, separator) as EnvironmentId;
  const threadId = key.slice(separator + 1) as ThreadId;
  let previous: ThreadDetailStatusSummary = EMPTY_THREAD_DETAIL_STATUS;
  return Atom.make((get): ThreadDetailStatusSummary => {
    const state = AsyncResult.getOrElse(
      get(environmentThreads.stateAtom(environmentId, threadId)),
      () => EMPTY_ENVIRONMENT_THREAD_STATE,
    ) as EnvironmentThreadState;
    const hasData = Option.isSome(state.data);
    const cacheRead = state !== EMPTY_ENVIRONMENT_THREAD_STATE;
    if (
      previous.status === state.status &&
      previous.error === state.error &&
      previous.history === state.history &&
      previous.hasData === hasData &&
      previous.cacheRead === cacheRead
    ) {
      return previous;
    }
    previous = {
      status: state.status,
      error: state.error,
      history: state.history,
      hasData,
      cacheRead,
    };
    return previous;
  }).pipe(Atom.setIdleTTL(0), Atom.withLabel(`mobile-thread-detail-status:${key}`));
});

export interface ThreadDetailTarget {
  readonly environmentId: EnvironmentId | null;
  readonly threadId: ThreadId | null;
}

export function useSelectedThreadDetailState() {
  const { selectedThreadDetailRef } = useThreadSelection();
  return useEnvironmentThread(
    selectedThreadDetailRef?.environmentId ?? null,
    selectedThreadDetailRef?.threadId ?? null,
  );
}

/** Holds stable through streamed text updates; changes only on sync/history/presence transitions. */
export function useSelectedThreadDetailStatus(): ThreadDetailStatusSummary {
  const { selectedThreadDetailRef } = useThreadSelection();
  return useAtomValue(
    selectedThreadDetailRef === null
      ? EMPTY_THREAD_DETAIL_STATUS_ATOM
      : threadDetailStatusAtomFamily(
          scopedThreadKey(selectedThreadDetailRef.environmentId, selectedThreadDetailRef.threadId),
        ),
  );
}

function useThreadProjection(target: ThreadDetailTarget): EnvironmentThread | null {
  return useAtomValue(
    target.environmentId === null || target.threadId === null
      ? EMPTY_THREAD_PROJECTION_ATOM
      : environmentThreadDetails.threadAtom({
          environmentId: target.environmentId,
          threadId: target.threadId,
        }),
  );
}

/** Keeps its value through streamed text; runs, sessions, and item status still update. */
export function useQuietThreadStructure(
  ref: ScopedThreadRef | null,
): EnvironmentThreadStructure | null {
  return useAtomValue(
    ref === null ? EMPTY_THREAD_STRUCTURE_ATOM : environmentThreadDetails.quietThreadAtom(ref),
  );
}

export function useSelectedThreadProjection(): EnvironmentThread | null {
  const { selectedThreadDetailRef } = useThreadSelection();
  return useThreadProjection({
    environmentId: selectedThreadDetailRef?.environmentId ?? null,
    threadId: selectedThreadDetailRef?.threadId ?? null,
  });
}

function useThreadVisibleTurnItems(
  target: ThreadDetailTarget,
): OrchestrationV2ThreadProjection["visibleTurnItems"] {
  return useAtomValue(
    target.environmentId === null || target.threadId === null
      ? EMPTY_VISIBLE_TURN_ITEMS_ATOM
      : environmentThreadDetails.visibleTurnItemsAtom({
          environmentId: target.environmentId,
          threadId: target.threadId,
        }),
  );
}

export function useSelectedThreadVisibleTurnItems(): OrchestrationV2ThreadProjection["visibleTurnItems"] {
  const { selectedThreadDetailRef } = useThreadSelection();
  return useThreadVisibleTurnItems({
    environmentId: selectedThreadDetailRef?.environmentId ?? null,
    threadId: selectedThreadDetailRef?.threadId ?? null,
  });
}

/** Visible turn items held through streamed assistant text; pair with `useAssistantMessageText`. */
export function useSelectedThreadTimelineVisibleTurnItems(): OrchestrationV2ThreadProjection["visibleTurnItems"] {
  const { selectedThreadDetailRef } = useThreadSelection();
  return useAtomValue(
    selectedThreadDetailRef === null
      ? EMPTY_VISIBLE_TURN_ITEMS_ATOM
      : environmentThreadDetails.timelineVisibleTurnItemsAtom(selectedThreadDetailRef),
  );
}

export function useAssistantMessageText(
  ref: ScopedThreadRef | null,
  itemId: string | null | undefined,
): string | null {
  return useAtomValue(
    ref === null || !itemId
      ? EMPTY_ASSISTANT_MESSAGE_TEXT_ATOM
      : environmentThreadDetails.assistantMessageTextAtom(ref, itemId),
  );
}

const EMPTY_WORKTREE_PATH_ATOM = Atom.make<string | null>(null);
const EMPTY_PENDING_REQUESTS_ATOM = Atom.make<PendingThreadRequests | null>(null);

export function useThreadWorktreePath(ref: ScopedThreadRef | null) {
  return useAtomValue(
    ref === null ? EMPTY_WORKTREE_PATH_ATOM : environmentThreadDetails.worktreePathAtom(ref),
  );
}

export function useSelectedThreadWorktreePath() {
  const { selectedThreadDetailRef } = useThreadSelection();
  return useThreadWorktreePath(selectedThreadDetailRef);
}

export function useSelectedThreadPendingRequests() {
  const { selectedThreadDetailRef } = useThreadSelection();
  return useAtomValue(
    selectedThreadDetailRef === null
      ? EMPTY_PENDING_REQUESTS_ATOM
      : environmentThreadDetails.pendingRequestsAtom(selectedThreadDetailRef),
  );
}
