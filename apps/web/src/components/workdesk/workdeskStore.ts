import type { OrgDispatchResult } from "@t3tools/contracts";
import { create } from "zustand";
import { persist } from "zustand/middleware";

// A decision id denotes a single question. A thread id can be reused for
// another request, so never persist it across application launches.
export function activeDeferrals(value: unknown, now: number, durableOnly = false) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => {
      const [id, until] = entry;
      return (
        (!durableOnly || /^(decision|stale):.+/.test(id)) &&
        typeof until === "number" &&
        until > now &&
        until <= now + 86400000
      );
    }),
  );
}

/** A thread route the workbench can return to. */
export interface WorkRef {
  readonly environmentId: string;
  readonly threadId: string;
}

/** What 「交代新目的」 sent, shown under the composer until dismissed. */
export interface GoalReceipt {
  readonly result: OrgDispatchResult;
  readonly projectTitle: string;
  readonly environmentId: string;
}

/**
 * The sidebar's list. Always the projects and sessions now: 团队 opens a page in the main column
 * and never replaces the list. Kept as a type so older saved state still loads.
 */
export type RailView = "work" | "team";

/** The right card's tabs for a piece of work. */
export type WorkdeskCardTab = "matter" | "subtasks" | "artifacts";

interface WorkdeskState {
  /** Which list the sidebar shows under 工作 / 团队. */
  readonly railView: RailView;
  /** The Bot last opened from 团队; null picks the chief. */
  readonly teamBotId: string | null;
  /** Each Bot's own ongoing conversation, by Bot id. */
  readonly botThreads: Readonly<Record<string, WorkRef>>;
  /** The work item the user last had open; the app returns here on launch. */
  readonly viewedTask: string | null;
  readonly lastItem: WorkRef | null;
  /** 「交代新目的」 draft mode on the shared composer. */
  readonly goalActive: boolean;
  /** The new-goal text, kept when the user steps back with Esc. */
  readonly goalDraft: string;
  /** The project key (`environmentId:projectId`) the new goal goes to; null follows the current one. */
  readonly goalProjectKey: string | null;
  readonly receipt: GoalReceipt | null;
  /** The signal whose sheet is open under the strip. */
  readonly openSignalId: string | null;
  readonly chiefJudgmentTarget: { readonly id: string } | null;
  /** Signals answered here, hidden until the next snapshot drops them. */
  readonly answeredSignalIds: readonly string[];
  /** Local reminders never answer, approve, or close work. */
  readonly deferredUntil: Readonly<Record<string, number>>;
  /** Work rows whose folded sub-tasks are shown. */
  readonly expandedRows: Readonly<Record<string, boolean>>;
  /** Projects the user folded or unfolded by hand. */
  readonly projectOpen: Readonly<Record<string, boolean>>;
  /** 「只看没做完」: the project list keeps only sessions that are not finished. */
  readonly onlyUnfinished: boolean;
  /**
   * Right-card folds the user opened (已完成 N 个, 更早 N 个), by `page:conversation`. Kept while
   * the app runs, not across launches: a new launch starts folded again.
   */
  readonly foldOpen: Readonly<Record<string, boolean>>;
  /** The right card's last chosen tab, remembered across launches; 这件事 the first time. */
  readonly cardTab: WorkdeskCardTab;
  /** Set when the user switches into the workbench: the sidebar opens the chief's conversation. */
  readonly entryRequested: boolean;
  requestEntry: () => void;
  consumeEntry: () => boolean;
  setCardTab: (tab: WorkdeskCardTab) => void;
  toggleFold: (key: string) => void;
  setOnlyUnfinished: (only: boolean) => void;
  setRailView: (view: RailView) => void;
  selectBot: (botId: string) => void;
  setBotThread: (botId: string, ref: WorkRef) => void;
  setLastItem: (ref: WorkRef) => void;
  startGoal: () => void;
  leaveGoal: () => void;
  setGoalDraft: (text: string) => void;
  setGoalProjectKey: (key: string | null) => void;
  showReceipt: (receipt: GoalReceipt) => void;
  dismissReceipt: () => void;
  setOpenSignalId: (id: string | null) => void;
  setChiefJudgmentTarget: (target: WorkdeskState["chiefJudgmentTarget"]) => void;
  /** The entry the chief's card is asking about right now; its sidebar row is marked. */
  readonly shownJudgmentId: string | null;
  markAnswered: (id: string) => void;
  skipJudgment: (id: string) => void;
  restoreJudgment: (id: string) => void;
  toggleRow: (key: string) => void;
  setProjectOpen: (key: string, open: boolean) => void;
}

export const useWorkdeskStore = create<WorkdeskState>()(
  persist(
    (set, get) => ({
      railView: "work",
      teamBotId: null,
      botThreads: {},
      viewedTask: null,
      lastItem: null,
      goalActive: false,
      goalDraft: "",
      goalProjectKey: null,
      receipt: null,
      openSignalId: null,
      chiefJudgmentTarget: null,
      shownJudgmentId: null,
      answeredSignalIds: [],
      deferredUntil: {},
      expandedRows: {},
      projectOpen: {},
      onlyUnfinished: true,
      cardTab: "matter",
      foldOpen: {},
      entryRequested: false,
      requestEntry: () => set({ entryRequested: true }),
      consumeEntry: () => {
        const requested = get().entryRequested;
        if (requested) set({ entryRequested: false });
        return requested;
      },
      setCardTab: (cardTab) => set((state) => (state.cardTab === cardTab ? state : { cardTab })),
      toggleFold: (key) =>
        set((state) => ({ foldOpen: { ...state.foldOpen, [key]: !state.foldOpen[key] } })),
      setOnlyUnfinished: (onlyUnfinished) => set({ onlyUnfinished }),
      // The list never leaves the projects: 团队 is a page in the main column.
      setRailView: () => set((state) => (state.railView === "work" ? state : { railView: "work" })),
      // A Bot's conversation takes the main column, so a new-goal draft steps aside (and is kept).
      // The list stays where it is: the chief has its own row above the projects.
      selectBot: (teamBotId) => set({ teamBotId, goalActive: false }),
      setBotThread: (botId, ref) =>
        set((state) => ({ botThreads: { ...state.botThreads, [botId]: ref } })),
      setLastItem: (lastItem) =>
        set((state) =>
          state.lastItem?.environmentId === lastItem.environmentId &&
          state.lastItem.threadId === lastItem.threadId
            ? state
            : { lastItem },
        ),
      startGoal: () => set({ goalActive: true, receipt: null, openSignalId: null }),
      leaveGoal: () => set({ goalActive: false }),
      setGoalDraft: (goalDraft) => set({ goalDraft }),
      setGoalProjectKey: (goalProjectKey) => set({ goalProjectKey }),
      showReceipt: (receipt) => set({ receipt, goalActive: false, goalDraft: "" }),
      dismissReceipt: () => set({ receipt: null }),
      setOpenSignalId: (openSignalId) => set({ openSignalId }),
      setChiefJudgmentTarget: (chiefJudgmentTarget) => set({ chiefJudgmentTarget }),
      markAnswered: (id) =>
        set((state) => ({
          answeredSignalIds: [...state.answeredSignalIds, id],
          openSignalId: null,
        })),
      restoreJudgment: (id) =>
        set((state) => {
          const deferredUntil = activeDeferrals(state.deferredUntil, Date.now());
          delete deferredUntil[id];
          return { deferredUntil };
        }),
      skipJudgment: (id) =>
        set((state) => {
          const now = Date.now();
          return {
            deferredUntil: { ...activeDeferrals(state.deferredUntil, now), [id]: now + 86400000 },
          };
        }),
      toggleRow: (key) =>
        set((state) => ({
          expandedRows: { ...state.expandedRows, [key]: !state.expandedRows[key] },
        })),
      setProjectOpen: (key, open) =>
        set((state) => ({ projectOpen: { ...state.projectOpen, [key]: open } })),
    }),
    {
      name: "stardust:workdesk:v1",
      version: 1,
      migrate: (saved) => ({ ...(saved as WorkdeskState), onlyUnfinished: true }),
      partialize: ({
        deferredUntil,
        railView,
        teamBotId,
        botThreads,
        lastItem,
        goalDraft,
        goalProjectKey,
        expandedRows,
        projectOpen,
        onlyUnfinished,
        cardTab,
      }) => ({
        deferredUntil: activeDeferrals(deferredUntil, Date.now(), true),
        cardTab,
        railView,
        teamBotId,
        botThreads,
        lastItem,
        goalDraft,
        goalProjectKey,
        expandedRows,
        projectOpen,
        onlyUnfinished,
      }),
      // The 定时 list is gone; its automations live with their Bot in the right card.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<WorkdeskState>;
        return {
          ...current,
          ...saved,
          deferredUntil: activeDeferrals(saved.deferredUntil, Date.now(), true),
          railView: "work",
          cardTab:
            saved.cardTab === "subtasks" || saved.cardTab === "artifacts"
              ? saved.cardTab
              : "matter",
          botThreads: saved.botThreads ?? {},
        };
      },
    },
  ),
);
