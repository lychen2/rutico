import { assistantDisplayName } from "./assistantDisplayName";
import { deskText } from "./deskText";
import { judgmentLabel } from "./workdeskLogic";
import { localizedReason } from "./workdeskInbox";
import { botReceipts, taskPhase, taskTitle } from "./chiefDeskLogic";
import { useEffect, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Ellipsis,
  MessageSquare,
  Plus,
} from "lucide-react";
import { BotIcon } from "~/components/stardust-icons";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useThreadRouteRef } from "~/hooks/useThreadRouteTarget";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import { useEnvironment, usePrimaryEnvironmentId } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";
import { environmentCatalog } from "~/connection/catalog";
import { useVisibleThreadShells } from "~/state/entities";
import { useOrgSnapshot } from "~/state/organization";
import { useMessages } from "gt-react";
import { useTaskBoard } from "~/taskBoard";
import {
  ConnectionStatusDot,
  connectionPhaseDotClassName,
  connectionPhasePingClassName,
} from "../ConnectionStatusDot";
import { sortBots, isActiveItem, threadOrgContext } from "../organization/orgLogic";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import {
  useBotOfThread,
  useDeskInbox,
  useOpenBotThread,
  useOpenWorkThread,
  useScheduledTasks,
  useWorkdeskRows,
} from "./useWorkdesk";
import { useWorkdeskStore } from "./workdeskStore";
import { MutekiMark } from "../sidebar/MutekiMark";
import { AssistantAvatar, useAssistantMascotStates } from "./AssistantAvatar";
import { hasUsedAssistants } from "./assistantUse";
import { botRoleText } from "./botRoleText";
import { botShortState } from "./workdeskTeamLogic";
import { PhoneContext } from "./phoneContext";
import { leaveWorkbenchOverlays } from "./workdeskActions";
import type { DeskEntry } from "./workdeskInbox";
import "./phoneShell.css";

const phoneTabs = () =>
  [
    ["chat", deskText("对话", "Chats"), MessageSquare],
    ["assistants", deskText("助手", "Assistants"), BotIcon],
    ["todo", deskText("待办", "To do"), CircleCheck],
  ] as const;
type Tab = ReturnType<typeof phoneTabs>[number][0];
const phoneStatusNames = () => ({
  decide: deskText("等你拍板", "Needs a decision"),
  act: deskText("等你处理", "Needs action"),
  failed: deskText("卡住", "Blocked"),
  running: deskText("在做", "Working"),
  delivered: deskText("已完成", "Done"),
  idle: deskText("空闲", "Idle"),
});

export function PhoneShell({ children }: { children: ReactNode }) {
  const tabs = phoneTabs();
  const statusNames = phoneStatusNames();
  const [selectedTab, setTab] = useState<Tab>("chat");
  const [drawer, setDrawer] = useState(false);
  const [fromTodos, setFromTodos] = useState(false);
  const [detail, setDetail] = useState<DeskEntry | null>(null);
  const ref = useThreadRouteRef();
  const primary = usePrimaryEnvironmentId();
  const env = useEnvironment(ref?.environmentId ?? primary);
  const retry = useAtomCommand(environmentCatalog.retryNow, { reportFailure: false });
  const phase = env?.connection.phase ?? "connecting";
  const pending = phase === "connecting" || phase === "reconnecting";
  const offline = !pending && phase !== "connected";
  const threads = useVisibleThreadShells();
  const thread = threads.find(
    (t) => t.environmentId === ref?.environmentId && t.id === ref.threadId,
  );
  const { rows, snapshot, nowMs } = useWorkdeskRows();
  const row = rows.find(
    (r) => r.thread.id === ref?.threadId && r.thread.environmentId === ref.environmentId,
  );
  const context = threadOrgContext(snapshot, ref?.environmentId === primary ? ref.threadId : null);
  const owner = useBotOfThread(ref);
  const { chief, others } = sortBots(snapshot.bots);
  const bot = owner ?? context?.bot ?? row?.bot ?? chief;
  const states = useAssistantMascotStates();
  const m = useMessages();
  // Hidden until the server answers, so the tab never shows and then disappears.
  const org = useOrgSnapshot();
  const usesAssistants = org.live && hasUsedAssistants(org.snapshot, threads, primary);
  const tab = selectedTab === "assistants" && !usesAssistants ? "chat" : selectedTab;
  const openBot = useOpenBotThread();
  const openThread = useOpenWorkThread();
  const { handleNewThread, defaultProjectRef } = useHandleNewThread();
  const project = thread
    ? scopeProjectRef(thread.environmentId, thread.projectId)
    : defaultProjectRef;
  const { actions, suggestions, occupied } = useDeskInbox();
  const { allTasks } = useScheduledTasks();
  const todos = [...actions, ...suggestions];
  const count = actions.filter((e) => e.tag === "拍板").length;
  const unfinished = rows.filter(
    (r) => r.unfinished && !occupied.has(r.key) && !suggestions.some((e) => e.row?.key === r.key),
  );
  const receipts = owner && ref ? botReceipts(snapshot, owner, ref.threadId) : [];
  const lastRound = context?.rounds.at(-1);
  const artifact =
    context?.item?.resultSummary ||
    lastRound?.evidence ||
    lastRound?.completed.join("、") ||
    receipts.find((item) => item.resultSummary)?.resultSummary;
  const next = context?.decisions.find((d) => d.status === "open")?.question || lastRound?.nextWake;
  const setLastItem = useWorkdeskStore((s) => s.setLastItem);
  const target = useWorkdeskStore((s) => s.setChiefJudgmentTarget);
  const parent =
    thread &&
    rows.find((r) =>
      r.children.some((c) => c.id === thread.id && c.environmentId === thread.environmentId),
    )?.thread.id;
  useEffect(() => {
    if (thread) setLastItem({ environmentId: thread.environmentId, threadId: thread.id });
  }, [thread, setLastItem]);
  const goToThread = (id: string, environmentId?: string, viaTodo = false) => {
    setTab("chat");
    setDrawer(false);
    setFromTodos(viaTodo);
    target(null);
    openThread(id, environmentId);
  };
  const openTodo = async (entry: DeskEntry) => {
    const task = allTasks.find((t) => t.id === entry.automationId);
    const board = useTaskBoard.getState().data?.tasks.find((t) => t.folder === entry.boardFolder);
    const source =
      entry.row?.thread ??
      threads.find(
        (t) =>
          t.id === task?.threadId ||
          (entry.automationId &&
            (t.source as { readonly scheduledTaskId?: string } | undefined)?.scheduledTaskId ===
              entry.automationId) ||
          board?.sessions.includes(t.id),
      );
    if (
      chief &&
      !entry.automationId &&
      !entry.boardFolder &&
      (entry.signal?.decision || !source || entry.id.startsWith("stale:"))
    ) {
      setFromTodos(true);
      setTab("chat");
      await openBot(chief);
      target({ id: entry.id });
    } else if (source) goToThread(entry.signal?.threadId ?? source.id, source.environmentId, true);
    else {
      setDetail(entry);
      setDrawer(true);
    }
  };
  const chat = tab === "chat";
  const bots = chief ? [chief, ...others] : others;
  const title =
    thread?.title ||
    context?.title ||
    (ref
      ? bot
        ? assistantDisplayName(bot)
        : undefined
      : deskText("新会话", "New conversation")) ||
    deskText("Muteki", "Muteki");
  const subtitle =
    bot && assistantDisplayName(bot) === title
      ? botRoleText(bot.role, m).split(/[、，。]|, /)[0] || assistantDisplayName(bot)
      : bot
        ? assistantDisplayName(bot)
        : undefined;
  return (
    <PhoneContext value={true}>
      <div data-phone-shell="">
        <header>
          {chat && (fromTodos || parent) && (
            <button
              type="button"
              aria-label={deskText("返回", "Back")}
              onClick={() => {
                if (fromTodos) {
                  setTab("todo");
                  setFromTodos(false);
                } else if (parent) goToThread(parent, ref?.environmentId);
              }}
            >
              <ChevronLeft />
            </button>
          )}
          {chat &&
            (usesAssistants && bot ? (
              <AssistantAvatar bot={bot} state={states.get(bot.id)} size={28} />
            ) : (
              <MutekiMark className="size-7 shrink-0" />
            ))}
          <button
            type="button"
            className="phone-title"
            disabled={!offline}
            onClick={() => env && void retry(env.environmentId)}
          >
            <strong>
              {chat
                ? title
                : tab === "assistants"
                  ? deskText("助手", "Assistants")
                  : deskText("待办", "To do")}
            </strong>
            {chat && (
              <small>
                <span>{subtitle || deskText("Muteki", "Muteki")}</span>
                <ConnectionStatusDot
                  dotClassName={connectionPhaseDotClassName(phase)}
                  pingClassName={connectionPhasePingClassName(phase)}
                />
                {offline
                  ? deskText("连不上电脑 · 点此重试", "Cannot reach your computer. Tap to retry.")
                  : pending
                    ? deskText("正在重连…", "Reconnecting…")
                    : deskText("已连接", "Connected")}
              </small>
            )}
          </button>
          {chat && (
            <button
              type="button"
              aria-label={deskText("成果、动态与详情", "Results, activity and details")}
              onClick={() => {
                setDetail(null);
                setDrawer(true);
              }}
            >
              <Ellipsis />
            </button>
          )}
        </header>
        <div className="phone-chat" hidden={!chat} inert={!chat}>
          {children}
        </div>
        {tab === "assistants" && (
          <section className="phone-list" aria-label={deskText("助手", "Assistants")}>
            {bots.map((b) => {
              const item = snapshot.workItems.find((w) => w.botId === b.id && isActiveItem(w));
              return (
                <button
                  key={b.id}
                  type="button"
                  aria-current={b.id === bot?.id ? "page" : undefined}
                  onClick={() => {
                    setFromTodos(false);
                    target(null);
                    setTab("chat");
                    void openBot(b);
                  }}
                >
                  <AssistantAvatar bot={b} state={states.get(b.id)} size={44} />
                  <span>
                    <strong>{assistantDisplayName(b)}</strong>
                    <small>
                      {botShortState(b, snapshot, nowMs, states.get(b.id))}
                      {(item?.title || b.role) && " · " + (item?.title || botRoleText(b.role, m))}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              );
            })}
          </section>
        )}
        {tab === "todo" && (
          <section className="phone-list" aria-label={deskText("待办", "To do")}>
            {todos.length > 0 && <h2>{deskText("等你判断", "Needs a decision")}</h2>}
            {todos.map((entry) => {
              const decision = entry.signal?.decision;
              const recommendation = decision?.options.find(
                (o) => o.id === decision.recommendedOptionId,
              );
              return (
                <button key={entry.id} type="button" onClick={() => void openTodo(entry)}>
                  <span>
                    <em>{judgmentLabel(entry.tag)}</em>
                    <strong>
                      {entry.id.startsWith("failed:") ? localizedReason(entry.title) : entry.title}
                    </strong>
                    {recommendation && (
                      <small>
                        {deskText("推荐 ·", "Suggested · ")} {recommendation.label}
                      </small>
                    )}
                  </span>
                  <ChevronRight />
                </button>
              );
            })}
            {unfinished.length > 0 && <h2>{deskText("没做完", "Unfinished")}</h2>}
            {unfinished.map((r) => (
              <button
                type="button"
                key={r.key}
                onClick={() => goToThread(r.thread.id, r.thread.environmentId, true)}
              >
                <i />
                <span>{r.thread.title}</span>
                <ChevronRight />
              </button>
            ))}
            {!todos.length && !unfinished.length && (
              <div className="phone-empty">
                <MutekiMark className="size-14" />
                {deskText("都处理完了", "All done")}
              </div>
            )}
          </section>
        )}
        <nav aria-label={deskText("手机工作台", "Mobile workbench")}>
          {tabs
            .filter(([id]) => id !== "assistants" || usesAssistants)
            .map(([id, label, Icon]) => (
              <button
                type="button"
                data-phone-tab={id}
                key={id}
                aria-pressed={tab === id}
                onClick={() => setTab(id)}
              >
                <Icon size={22} strokeWidth={1.7} />
                {label}
                {id === "todo" && count > 0 && <b>{count}</b>}
              </button>
            ))}
        </nav>
        <Dialog open={drawer} onOpenChange={setDrawer}>
          <DialogPopup className="phone-sheet" bottomStickOnMobile={false}>
            <DialogTitle>{detail?.title ?? title}</DialogTitle>
            {detail ? (
              <p>
                {allTasks.find((t) => t.id === detail.automationId)?.lastRunError ||
                  judgmentLabel(detail.tag)}
              </p>
            ) : (
              <>
                <h3>{deskText("目标和状态", "Goal and status")}</h3>
                <p>
                  {context?.goal || title}
                  {row && " · " + statusNames[row.badge.kind]}
                </p>
                {next && (
                  <>
                    <h3>{deskText("下一步", "Next step")}</h3>
                    <p>{next}</p>
                  </>
                )}
                {!!row?.children.length && (
                  <>
                    <h3>{deskText("子任务", "Subtasks")}</h3>
                    {row.children.map((t) => (
                      <button
                        type="button"
                        key={t.id}
                        onClick={() => goToThread(t.id, t.environmentId)}
                      >
                        {t.title}
                        <ChevronRight />
                      </button>
                    ))}
                  </>
                )}
                {receipts.length > 0 && (
                  <>
                    <h3>{deskText("任务动态", "Activity")}</h3>
                    {receipts.map((item) => {
                      const id = item.threadId;
                      const label = taskTitle(item) + " · " + taskPhase(item);
                      return id ? (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => goToThread(id, primary ?? undefined)}
                        >
                          {label}
                          <ChevronRight />
                        </button>
                      ) : (
                        <p key={item.id}>{label}</p>
                      );
                    })}
                  </>
                )}
                {artifact && (
                  <>
                    <h3>{deskText("最新产物", "Latest result")}</h3>
                    <p>{artifact}</p>
                  </>
                )}
                {project && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawer(false);
                      setFromTodos(false);
                      leaveWorkbenchOverlays();
                      void handleNewThread(project);
                    }}
                  >
                    <Plus />
                    {deskText("新会话", "New conversation")}
                  </button>
                )}
                {rows.length > 1 && (
                  <>
                    <h3>{deskText("其他对话", "Other conversations")}</h3>
                    {rows
                      .filter((r) => r.key !== row?.key)
                      .map((r) => (
                        <button
                          type="button"
                          key={r.key}
                          onClick={() => goToThread(r.thread.id, r.thread.environmentId)}
                        >
                          {r.thread.title}
                          <ChevronRight />
                        </button>
                      ))}
                  </>
                )}
              </>
            )}
          </DialogPopup>
        </Dialog>
      </div>
    </PhoneContext>
  );
}
