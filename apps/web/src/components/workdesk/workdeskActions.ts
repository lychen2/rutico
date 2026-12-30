import { useOrcaBotStore } from "../orcaSidebar/orcaBotStore";
import { useWorkdeskStore } from "./workdeskStore";

/**
 * 「交代新目的」 (⌘N or the sidebar button): close any overlay page and switch the shared
 * composer to a new-goal draft. The sidebar takes the user back to a work item first when the
 * current page has no composer.
 */
export function startGoalMode(): void {
  useOrcaBotStore.getState().setActivePanel(null);
  useWorkdeskStore.getState().startGoal();
}

/** Task ledger stays outside the conversation, including when opened from the sidebar. */
export function openChiefDesk(itemId?: string, decisionId?: string): void {
  useWorkdeskStore.getState().leaveGoal();
  useOrcaBotStore
    .getState()
    .setActivePanel(
      itemId
        ? { kind: "chief", itemId, ...(decisionId ? { decisionId } : {}) }
        : { kind: "chief", all: true, ...(decisionId ? { decisionId } : {}) },
    );
}

/** Routes that show the chat composer, where the new-goal draft can open. */
export function routeHasComposer(pathname: string): boolean {
  return pathname === "/" || pathname.startsWith("/draft/") || /^\/[^/]+\/[^/]+$/.test(pathname)
    ? !/^\/(settings|usage|issues|pull-requests|workflows|new)(\/|$)/.test(pathname)
    : false;
}

/**
 * Before ⌘N or 「新会话」 starts a plain new session: close an overlay page (今日简报, 全部工作项)
 * and step out of a new-goal draft, so the new session shows at once.
 */
export function leaveWorkbenchOverlays(): void {
  useOrcaBotStore.getState().setActivePanel(null);
  const store = useWorkdeskStore.getState();
  store.leaveGoal();
  store.setRailView("work");
}

let newSessionAction: (() => void) | null = null;

/**
 * The workbench sidebar hands over its 「新会话」 action so ⌘N runs exactly the same thing: a new
 * session in the current project, else the last used one, else the default; a picker only when
 * there is no project.
 */
export function registerWorkbenchNewSession(action: () => void): () => void {
  newSessionAction = action;
  return () => {
    if (newSessionAction === action) newSessionAction = null;
  };
}

/** Runs the sidebar's 「新会话」; false when the workbench sidebar is not mounted. */
export function runWorkbenchNewSession(): boolean {
  if (!newSessionAction) return false;
  newSessionAction();
  return true;
}

/** Puts the caret in the composer once the new page has rendered. */
export function focusComposerSoon(): void {
  requestAnimationFrame(() => {
    const editor = document.querySelector<HTMLElement>(
      '[data-chat-composer-form] [data-testid="composer-editor"]',
    );
    editor?.focus();
  });
}
