import { deskText } from "./deskText";
import { readCustomLocale } from "../../i18n/customLocale";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { CheckIcon, ChevronDownIcon, SparkleIcon } from "~/components/stardust-icons";
import { useEffect, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { useOrgCommands, useOrgSnapshot } from "../../state/organization";
import { useWorkbenchMode } from "../../workbenchMode";
import { botShortName, sortBots } from "../organization/orgLogic";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { toastManager } from "../ui/toast";
import { useOpenWorkThread } from "./useWorkdesk";
import { WORKDESK_ICON } from "./WorkdeskPanelChrome";
import { useWorkdeskStore } from "./workdeskStore";

export const goalPlaceholder = () => deskText("说一个新目的，总管家会新建一件事去办，不会混进这段对话……", "Describe a new goal. The chief will start a separate task and keep this chat as it is…");

/** Classes for the shared composer surface while it holds a new goal: a purple border. */
export const GOAL_SURFACE_CLASS =
  "shadow-[0_0_0_1.5px_var(--stardust-accent,#6d5ce8),0_8px_24px_color-mix(in_srgb,var(--stardust-accent,#6d5ce8)_14%,transparent)]";

/**
 * The new-goal draft on the shared composer. Entering it parks the thread's draft and shows the
 * goal draft; leaving (Esc, or after sending) puts the thread's draft back and keeps an unsent goal.
 * Sending creates a new work item through the org dispatch path instead of posting here.
 */
export function useGoalComposer(input: {
  readonly promptRef: React.RefObject<string>;
  readonly setPrompt: (text: string) => void;
  readonly focusComposer: () => void;
  readonly draftTargetKey: string;
  readonly environmentId: string;
  readonly projectId: string | null;
}): {
  readonly goalMode: boolean;
  readonly submitGoal: () => boolean;
  readonly leaveGoal: () => void;
} {
  const orca = useWorkbenchMode((state) => state.mode === "orca");
  const goalActive = useWorkdeskStore((state) => state.goalActive);
  // 今日简报 keeps the composer on a new goal for the chief, before and after each send.
  // 今日简报 is its own page now; only an explicit new-goal draft turns the composer.
  const goalMode = orca && goalActive;
  const parked = useRef<{ readonly key: string; readonly text: string } | null>(null);
  const { promptRef, setPrompt, focusComposer, draftTargetKey } = input;
  const commands = useOrgCommands();
  const { snapshot } = useOrgSnapshot();
  const projects = useProjects();
  const [sending, setSending] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- swaps the composer text between the thread's draft and the new-goal draft as the mode toggles
  useEffect(() => {
    if (!goalMode) return;
    parked.current = { key: draftTargetKey, text: promptRef.current };
    setPrompt(useWorkdeskStore.getState().goalDraft);
    focusComposer();
    return () => {
      const store = useWorkdeskStore.getState();
      // Sending clears the goal; leaving keeps what was typed for next time.
      if (store.goalActive || store.receipt === null) store.setGoalDraft(promptRef.current);
      setPrompt(parked.current?.text ?? "");
      parked.current = null;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- only the mode and the draft target decide when the texts swap
  }, [goalMode, draftTargetKey]);

  const submitGoal = () => {
    const text = promptRef.current.trim();
    if (!text || sending) return false;
    const { chief } = sortBots(snapshot.bots);
    if (!chief) {
      toastManager.add({ type: "error", title: deskText("还没有总管家", "No chief yet"), description: deskText("组织服务还没连上", "The team service is not connected") });
      return false;
    }
    const store = useWorkdeskStore.getState();
    const target = resolveGoalProject(
      store.goalProjectKey,
      input.environmentId,
      input.projectId,
      projects,
    );
    if (!target) {
      toastManager.add({ type: "error", title: deskText("先选一个项目", "Choose a project first") });
      return false;
    }
    setSending(true);
    void commands
      .dispatch({
        botId: chief.id,
        text,
        projectId: target.projectId,
        kind: null,
        modelSelection: null,
      })
      .then((result) => {
        setSending(false);
        if (!result.ok) {
          toastManager.add({
            type: "error",
            title: deskText("没接上单，草稿还在", "Could not start the task. Your draft is safe."),
            description: result.message,
          });
          return;
        }
        promptRef.current = "";
        setPrompt("");
        useWorkdeskStore.getState().setGoalDraft("");
        useWorkdeskStore.getState().showReceipt({
          result: result.value,
          projectTitle: target.title,
          environmentId: target.environmentId,
        });
      });
    return true;
  };

  return { goalMode, submitGoal, leaveGoal: () => useWorkdeskStore.getState().leaveGoal() };
}

function resolveGoalProject(
  chosenKey: string | null,
  environmentId: string,
  currentProjectId: string | null,
  projects: ReturnType<typeof useProjects>,
): { readonly projectId: string; readonly environmentId: string; readonly title: string } | null {
  const live = projects.filter((project) => project.archivedAt == null);
  const byKey = (key: string | null) =>
    key
      ? live.find(
          (project) => scopedProjectKey(scopeProjectRef(project.environmentId, project.id)) === key,
        )
      : undefined;
  const project =
    byKey(chosenKey) ??
    live.find(
      (candidate) => candidate.id === currentProjectId && candidate.environmentId === environmentId,
    ) ??
    live[0];
  return project
    ? { projectId: project.id, environmentId: project.environmentId, title: project.title }
    : null;
}

/** 「新目的 → ✦ 总管家 · 项目 ▾」 above the composer text. */
export function GoalTargetLine({
  environmentId,
  projectId,
}: {
  readonly environmentId: string;
  readonly projectId: string | null;
}) {
  const projects = useProjects().filter(
    (project) => project.archivedAt == null && !project.isScratch,
  );
  const { snapshot } = useOrgSnapshot();
  const { chief } = sortBots(snapshot.bots);
  const chosenKey = useWorkdeskStore((state) => state.goalProjectKey);
  const setChosenKey = useWorkdeskStore((state) => state.setGoalProjectKey);
  const [open, setOpen] = useState(false);
  const target = resolveGoalProject(chosenKey, environmentId, projectId, projects);
  return (
    <div data-workdesk-goal-line="" className="mb-1.5 flex items-center gap-2 text-[13.5px]">
      <span className="text-muted-foreground">{deskText("新目的 →", "New goal →")}</span>
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--stardust-accent,#6d5ce8)_10%,transparent)] px-2.5 font-semibold text-[var(--stardust-accent,#6d5ce8)]">
        <SparkleIcon {...WORKDESK_ICON} className="size-4 fill-current" />
        {chief ? botShortName(chief) : deskText("总管家", "Chief")}
      </span>
      <span className="text-muted-foreground">·</span>
      <span className="text-muted-foreground">{deskText("项目", "Project")}</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              data-workdesk-goal-project=""
              className="inline-flex h-7 max-w-[14rem] cursor-pointer items-center gap-1 rounded-full bg-muted px-2.5 font-semibold text-foreground hover:bg-accent"
            >
              <span className="truncate">{target?.title ?? deskText("选项目", "Choose project")}</span>
              <ChevronDownIcon {...WORKDESK_ICON} className="size-4" />
            </button>
          }
        />
        <PopoverPopup side="top" align="start" width="sm" padding="compact">
          <div
            role="menu"
            aria-label={deskText("放到哪个项目", "Choose a project for this task")}
            className="flex max-h-72 flex-col overflow-y-auto"
          >
            {projects.map((project) => {
              const key = scopedProjectKey(scopeProjectRef(project.environmentId, project.id));
              const selected =
                target?.projectId === project.id && target.environmentId === project.environmentId;
              return (
                <button
                  key={key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    setChosenKey(key);
                    setOpen(false);
                  }}
                  className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-[13.5px] text-foreground hover:bg-accent"
                >
                  <CheckIcon
                    {...WORKDESK_ICON}
                    className={cn("size-4", selected ? "visible" : "invisible")}
                  />
                  <span className="min-w-0 flex-1 truncate">{project.title}</span>
                </button>
              );
            })}
          </div>
        </PopoverPopup>
      </Popover>
      <span className="flex-1" />
      <span className="text-[12.5px] text-muted-foreground">{deskText("Esc 回到原来那件事", "Esc to return to the original task")}</span>
    </div>
  );
}

/** 「✓ 已接单 · 新建了一件事「…」，在 自媒体 下」 with 打开 › and 撤回, until dismissed. */
export function GoalReceiptCard() {
  const receipt = useWorkdeskStore((state) => state.receipt);
  const dismiss = useWorkdeskStore((state) => state.dismissReceipt);
  const commands = useOrgCommands();
  const openThread = useOpenWorkThread();
  const [withdrawn, setWithdrawn] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(receipt);
  if (receipt !== lastReceipt) {
    setLastReceipt(receipt);
    setWithdrawn(false);
  }
  if (!receipt) return null;
  const { result } = receipt;
  const duty = result.interpretedKind === "duty";
  return (
    <div
      data-workdesk-goal-receipt=""
      role="status"
      className={cn(
        "mb-2 rounded-2xl px-4 py-3 text-[14px] leading-[22px]",
        withdrawn
          ? "bg-muted text-muted-foreground"
          : "bg-[color-mix(in_srgb,var(--success)_8%,var(--card))] text-foreground shadow-[0_0_0_1px_color-mix(in_srgb,var(--success)_28%,transparent)]",
      )}
    >
      <div>
        <b className={cn("font-semibold", withdrawn ? "" : "text-success")}>
          {withdrawn ? deskText("已撤回", "Withdrawn") : deskText("✓ 已接单", "✓ Accepted")}
        </b>
        {" · "}{deskText("新建了一件事「", "Created “")}{result.workItem.title}{deskText("」，在", "” in ")}{" "}
        <b className="font-semibold">{receipt.projectTitle}</b> {deskText("下", " ")}
      </div>
      {withdrawn ? null : (
        <div className="text-[13px] text-muted-foreground">
          {duty ? deskText("当成长期职责，按时醒来；", "Recurring duty. Runs on schedule. ") : deskText("做完交「本轮状态」；", "A status report is due on completion. ")}
          {result.workItem.workerLabel ?? (readCustomLocale() === "en" ? `Assigned to ${result.modelLabel}` : `由 ${result.modelLabel} 来做`)}
          {deskText("，要你拍板时会出现在顶部「需要你」", ". Decisions appear under Needs you.")}
        </div>
      )}
      <div className="mt-1 flex items-center gap-4 text-[13.5px] font-semibold">
        {withdrawn ? null : (
          <>
            <button
              type="button"
              data-workdesk-receipt-open=""
              onClick={() => {
                dismiss();
                openThread(result.threadId, receipt.environmentId);
              }}
              className="cursor-pointer text-[var(--stardust-accent,#6d5ce8)] hover:underline"
            >
              {deskText("打开 ›", "Open ›")}
            </button>
            <button
              type="button"
              data-workdesk-receipt-withdraw=""
              onClick={() =>
                void (
                  duty && result.duty
                    ? commands.revokeDuty(result.duty.id)
                    : commands.cancelWorkItem(result.workItem.id)
                ).then((outcome) => {
                  if (outcome.ok) setWithdrawn(true);
                  else
                    toastManager.add({
                      type: "error",
                      title: deskText("没撤回成功", "Could not withdraw the task"),
                      description: outcome.message,
                    });
                })
              }
              className="cursor-pointer text-muted-foreground hover:text-foreground"
            >
              {deskText("撤回", "Withdraw")}
            </button>
          </>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={dismiss}
          className="cursor-pointer text-[12.5px] font-normal text-muted-foreground hover:text-foreground"
        >
          {deskText("知道了", "Got it")}
        </button>
      </div>
    </div>
  );
}
