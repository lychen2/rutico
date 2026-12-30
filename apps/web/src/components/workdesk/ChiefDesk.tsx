import { chiefSurface } from "~/lib/documentSurface";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts";
import ConnectedThreadPane from "../workflows/WorkflowThreadPane";
import { ChiefTaskStateBar, Withdraw } from "./ChiefTaskStateBar";
import { EvidenceText, URL_PATTERN } from "./EvidenceText";

import { MutekiActivity } from "../MutekiActivity";
import { uiText } from "../../i18n";
import { useMessages } from "gt-react";
import { botRoleText } from "./botRoleText";
import type { OrgBot, OrgDecision, OrgWorkItem } from "@t3tools/contracts";
import { useEffect, useState, useRef } from "react";
import {
  Link,
  CircleDashed,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  ClipboardList,
  FileText,
  Inbox,
  LockKeyhole,
  MessageCircle,
  Monitor,
  PanelRight,
  PenLine,
  Plus,
  ShieldCheck,
  X,
  AlertCircle,
} from "lucide-react";
import { BotIcon } from "~/components/stardust-icons";
import { useProjects } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useOrgSnapshot } from "../../state/organization";
import { useOrcaBotStore, type OrcaCommandPanel } from "../orcaSidebar/orcaBotStore";
import { prettyModelSlug } from "../organization/orgLogic";
import { QuotaTopbar } from "../usage/QuotaTopbar";
import { SidebarTrigger } from "../ui/sidebar";
import { useWorkdeskStore } from "./workdeskStore";
import {
  useDeskInbox,
  useOpenInboxEntry,
  useOpenBotThread,
  useOpenWorkThread,
  useWorkdeskRows,
} from "./useWorkdesk";
import { isWorking, judgmentLabel } from "./workdeskLogic";
import { WorkdeskBotHeader } from "./WorkdeskBotHeader";
import { SidebarAssistantAvatar } from "./SidebarAssistantAvatar";
import { ChiefDecision } from "./ChiefDecision";
import {
  hasResults,
  stateBarModel,
  budgetAlerts,
  matchesTask,
  chiefItems,
  taskTitle,
  finishedWork,
  recordsFor,
  taskPhase,
} from "./chiefDeskLogic";
import styles from "./chiefDesk.module.css";

type Desk = Extract<NonNullable<OrcaCommandPanel>, { kind: "chief" }>;
const dateLabel = (s: string) =>
  new Date(s).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const roleCopy = (s?: string) =>
  s
    ?.replace(/\b(?:Orca\s*\/\s*)?T3(?: Code)?\b/g, uiText("Muteki"))
    .replace(/\bOrca\b/g, uiText("Muteki"));
const greeting = () => {
  const h = new Date().getHours();
  return h < 5
    ? uiText("It's late")
    : h < 12
      ? uiText("Good morning")
      : h < 18
        ? uiText("Good afternoon")
        : uiText("Good evening");
};
function Face({ bot }: { bot: OrgBot | undefined }) {
  return bot ? <SidebarAssistantAvatar bot={bot} size={28} /> : <BotIcon />;
}

export function ChiefDesk({ panel }: { panel: Desk }) {
  const { snapshot: s, live, error } = useOrgSnapshot();
  const m = useMessages();
  const env = usePrimaryEnvironmentId();
  const projects = useProjects().filter((p) => !p.archivedAt && p.environmentId === env);
  const { rows } = useWorkdeskRows(true);
  const inbox = useDeskInbox();
  const openInbox = useOpenInboxEntry();
  const reviewParents = new Map(
    s.workItems.flatMap((j) =>
      j.reviewForRunId && j.parentItemId ? [[j.id, j.parentItemId] as const] : [],
    ),
  );
  const taskId = (id?: string | null) => (id ? (reviewParents.get(id) ?? id) : undefined);
  const entryTask = (q: (typeof inbox.actions)[number]) =>
    taskId(q.itemId ?? q.row?.item?.id ?? q.signal?.decision?.workItemId);
  const chat = useOpenBotThread("conversation");
  const openThread = useOpenWorkThread();
  const switchPanel = useOrcaBotStore((t) => t.setActivePanel);
  const draft = useWorkdeskStore((t) => t.goalDraft);
  const bot = (id?: string) => s.bots.find((b) => b.id === id);
  const chief = s.bots.find((b) => b.isChief);
  const owner = bot(panel.botId) ?? chief;
  const [selected, select] = useState(panel.itemId);
  // The task can also change inside the desk, without replacing the outer panel.
  useEffect(() => {
    useWorkdeskStore.setState({ viewedTask: selected ?? null });
    return () => {
      useWorkdeskStore.setState({ viewedTask: null });
    };
  }, [selected]);
  const requested = s.workItems.find((j) => j.id === selected);
  const item = requested?.reviewForRunId
    ? s.workItems.find((j) => j.id === requested.parentItemId)
    : requested;
  // The embedded conversation does not change the router, so its path must be saved here.
  const resumeId = item?.awaitingPredecessor ? null : item?.threadId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persist the last execution thread for startup
  useEffect(() => {
    if (env && resumeId)
      useWorkdeskStore.getState().setLastItem({ environmentId: env, threadId: resumeId });
  }, [env, resumeId]);
  const [all, setAll] = useState(Boolean(panel.all));
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(
    panel.all && panel.decisionId ? uiText("My action items") : uiText("All"),
  );
  const [inspect, showInspect] = useState<"auto" | "open" | "off">("auto");
  const [tab, setTab] = useState(0);

  const [sheet, setSheet] = useState(false);
  const [earlier, setEarlier] = useState(false);
  const taskComposer = useRef<((prompt?: string) => void) | null>(null);
  const selectedModel = item?.workerModel ?? owner?.modelSelection;
  const layout = useRef<HTMLDivElement>(null);
  const list = chiefItems(s, owner);
  const visibleIds = new Set(list.map((j) => j.id));
  const inScope = (q: (typeof inbox.actions)[number]) => {
    const id = entryTask(q);
    return (
      !owner ||
      owner.isChief ||
      (id ? visibleIds.has(id) : (q.signal?.decision?.botId ?? q.row?.bot?.id) === owner.id)
    );
  };
  const queue = inbox.actions.filter(inScope);
  const [page, setPage] = useState(() =>
    Math.max(
      0,
      s.decisions
        .filter((d) => d.status === "open" && taskId(d.workItemId) === taskId(panel.itemId))
        .findIndex((d) => d.id === panel.decisionId),
    ),
  );
  const view = useRef<HTMLDivElement>(null);
  const alerts = budgetAlerts(s).filter((a) => all || owner?.isChief || a.bot.id === owner?.id);
  const pendingItems = new Set(queue.map(entryTask));
  const active = list.filter(
    (j) =>
      !finishedWork(j) &&
      !pendingItems.has(j.id) &&
      j.status !== "waiting_user" &&
      j.status !== "blocked",
  );
  const held = list.filter((j) => pendingItems.has(j.id));
  const done = list.filter((x) => x.status === "done");
  const openDecisions = s.decisions.filter(
    (d) =>
      d.status === "open" &&
      (item
        ? taskId(d.workItemId) === item.id
        : queue.some((q) => q.signal?.decision?.id === d.id)),
  );
  const current = openDecisions[page % Math.max(1, openDecisions.length)];
  const attention = queue.filter((q) => !q.signal?.decision && !entryTask(q));
  const extras = held.filter((j) => !openDecisions.some((d) => taskId(d.workItemId) === j.id));
  const pending = queue.length;
  const general = rows.filter(
    (r) => !r.item && isWorking(r.thread) && owner?.isChief && !inbox.occupied.has(r.key),
  );
  const show = (j?: OrgWorkItem, decisionId?: string) => {
    setSheet(false);
    setEarlier(false);
    select(j?.id);
    setTab(0);
    setPage(
      decisionId
        ? Math.max(
            0,
            s.decisions
              .filter((d) => d.status === "open" && taskId(d.workItemId) === j?.id)
              .findIndex((d) => d.id === decisionId),
          )
        : 0,
    );
    view.current?.scrollTo(0, 0);
    if (inspect === "open") showInspect("auto");
  };
  const openAll = () => {
    show();
    setAll(true);
    setFilter(uiText("All"));
  };
  const contact = (b: OrgBot) => switchPanel({ kind: "chief", botId: b.id });
  const open = (id?: string | null) => {
    if (id && env) openThread(id, env);
  };
  const back = () => {
    if (selected) show();
    else if (all) setAll(false);
    else if (owner && !owner.isChief && chief) contact(chief);
    else switchPanel(null);
  };
  const assign = () => {
    const b = chief ?? owner;
    if (b) void chat(b, draft);
  };
  function phase(j: OrgWorkItem) {
    return (
      <span data-state={j.status} className={styles["cd-phase"]}>
        {j.status === "done" ? (
          <CheckCircle2 />
        ) : j.status === "queued" ? (
          <CircleDashed />
        ) : j.status === "blocked" || j.status === "waiting_user" ? (
          <i />
        ) : j.status === "cancelled" ? null : (
          <MutekiActivity running={j.status === "running"} />
        )}
        {taskPhase(j)}
      </span>
    );
  }
  const jobRow = (j: OrgWorkItem) => {
    const b = bot(j.botId),
      Icon =
        b?.id === "bot-release"
          ? Monitor
          : b?.id === "bot-media"
            ? PenLine
            : b?.id === "bot-radar"
              ? ShieldCheck
              : FileText;
    return (
      <button
        type="button"
        key={j.id}
        data-chief-item={j.id}
        className={styles["cd-row"]}
        onClick={() => show(j)}
      >
        <span className={styles["cd-tile"]} data-accent={b?.accent}>
          <Icon />
        </span>
        <span className={styles["cd-fill"]}>
          <strong>{taskTitle(j)}</strong>
          <small>
            {projects.find((p) => p.id === j.projectId)?.title} · {b?.name ?? uiText("Unassigned")}{" "}
            · {j.reviewSummary || j.resultSummary || j.acceptance || dateLabel(j.updatedAt)}
          </small>
        </span>
        {phase(j)}
        <ChevronRight />
      </button>
    );
  };
  const teamRow = (b: OrgBot) => (
    <button key={b.id} className={styles["cd-row"]} onClick={() => contact(b)}>
      <Face bot={b} />
      <span className={styles["cd-fill"]}>
        <strong>{b.name}</strong>
        <small>{roleCopy(botRoleText(b.role, m))}</small>
      </span>
      <ChevronRight />
    </button>
  );
  const renderDecision = (d: OrgDecision, paged = false, compact = false) => {
    const work = s.workItems.find((w) => w.id === taskId(d.workItemId));
    const projectTitle = projects.find((p) => p.id === work?.projectId)?.title;
    return (
      <ChiefDecision
        key={d.id}
        decision={d}
        onAnswered={() => setSheet(false)}
        editingDelivery={compact && sheet}
        acceptActions={
          compact
            ? (begin) => {
                if (!sheet) begin();
                setSheet(!sheet);
              }
            : undefined
        }
        onSnooze={
          queue.some((q) => q.signal?.decision?.id === d.id)
            ? () => {
                useWorkdeskStore.getState().skipJudgment("decision:" + d.id);
                if (item) show();
              }
            : undefined
        }
        bot={
          item
            ? undefined
            : owner?.isChief || owner?.id !== d.botId || !projectTitle
              ? bot(d.botId)
              : undefined
        }
        project={item ? undefined : projectTitle}
        onDetails={!item && work ? () => show(work) : null}
        onOpenWork={d.threadId ? () => open(d.threadId) : null}
        pager={
          paged && openDecisions.length > 1
            ? {
                count: openDecisions.length,
                index: page % openDecisions.length,
                move: setPage,
              }
            : undefined
        }
      />
    );
  };
  const decision = current && renderDecision(current, true);
  const recent = done;
  const liveCount = active.length + general.length;
  const body = owner?.isChief ? (
    <div className={styles["cd-hero"]}>
      <div
        aria-hidden="true"
        className="mx-auto mb-3 h-1.5 w-20 rounded-full bg-gradient-to-r from-kawaii-lavender/70 via-kawaii-pink/70 to-primary/70"
      />
      <h1>{greeting()}</h1>
      <p>
        {!live
          ? uiText("Connecting to the task log…")
          : pending
            ? uiText("You have {count} items to check.", { count: pending })
            : liveCount
              ? uiText("Tracking {count} items. No action needed.", { count: liveCount })
              : uiText("All caught up. What would you like me to handle?")}
      </p>
    </div>
  ) : owner ? (
    <div className={styles["cd-assistant"]}>
      <Face bot={owner} />
      <div>
        <h1>{owner.name}</h1>
        <p>{roleCopy(botRoleText(owner.role, m))}</p>
      </div>
    </div>
  ) : null;
  function home() {
    return (
      <>
        {body}
        {pending > 0 && (
          <>
            <div className={styles["cd-section"]}>
              <span className={styles["cd-pip"]} aria-hidden="true" />
              {uiText("My action items")}
              <small>{pending}</small>
              {pending > 1 && (
                <button
                  onClick={() => {
                    openAll();
                    setFilter(uiText("My action items"));
                  }}
                >
                  {uiText("View all")}
                  <ChevronRight />
                </button>
              )}
            </div>
            {decision}
            {extras.slice(0, 2).map(jobRow)}
            {attention.slice(0, 2).map((q) => (
              <button className={styles["cd-row"]} key={q.id} onClick={() => openInbox(q)}>
                <span className={styles["cd-tile"]} data-accent="orange">
                  <Inbox />
                </span>
                <span className={styles["cd-fill"]}>
                  <strong>{q.title}</strong>
                  <small>{q.signal?.title}</small>
                </span>
                {judgmentLabel(q.tag)}
                <ChevronRight />
              </button>
            ))}
          </>
        )}
        <div className={styles["cd-section"]}>
          {uiText("Following up")}
          <small>{liveCount}</small>
          <button data-chief-assign="" onClick={assign}>
            <Plus /> {uiText("Assign a new goal")}
          </button>
        </div>
        {active.slice(0, 5).map(jobRow)}
        {general.slice(0, 3).map((r) => (
          <button
            key={r.key}
            className={styles["cd-row"]}
            onClick={() => openThread(r.thread.id, r.thread.environmentId)}
          >
            <span className={styles["cd-tile"]}>
              <MessageCircle />
            </span>
            <span className={styles["cd-fill"]}>
              <strong>{r.thread.title}</strong>
              <small>{uiText("Running conversation · Unassigned")}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
        {!liveCount && (
          <button className={styles["cd-empty"]} data-chief-assign="" onClick={assign}>
            <ClipboardList />
            <span>{uiText("Set a goal and choose an assignee and a reviewer")}</span>
            <ArrowRight />
          </button>
        )}
        <div className={styles["cd-section"]}>
          {uiText("Recent deliveries")}
          <button onClick={openAll}>
            {uiText("All tasks")}
            <ChevronRight />
          </button>
        </div>
        {recent.length ? (
          recent.slice(0, 3).map(jobRow)
        ) : (
          <p>{uiText("Accepted deliveries will appear here.")}</p>
        )}
      </>
    );
  }
  const history = item ? recordsFor(s, item) : [];
  const member = bot(item?.botId),
    checker = bot(item?.reviewerBotId);

  const prior = s.workItems.find((w) => w.id === item?.dependsOn?.itemId);
  const tabs = [uiText("Task results"), uiText("Task activity"), uiText("Details")];
  function requirements(j: OrgWorkItem) {
    const previous = j.priorVersions?.at(-1);
    const current =
      previous && j.goal.startsWith(previous.goal + "\n\n")
        ? j.goal.slice(previous.goal.length + 2)
        : j.goal;

    const n = j.priorVersions?.length ?? 0;
    return (
      <>
        <details data-chief-history="">
          <summary>
            {uiText("Task requirements")} · v{n + 1}
            {n ? " · " + uiText("Task history count").replace("{n}", String(n)) : ""}
          </summary>
          <Clamp text={j.resultVersion ? j.title : current} lines={6} />
          {j.priorVersions?.map((v, i) => (
            <div key={v.threadId} className="my-2 border-t pt-2">
              <div className="mb-2 whitespace-pre-wrap wrap-anywhere">
                v{i + 1} · {v.goal}
              </div>
              {[v.resultSummary, v.evidence, v.reviewSummary, v.reviewEvidence].map(
                (text, index) =>
                  text && (
                    <p className={styles["cd-pre"]} key={index}>
                      {text}
                    </p>
                  ),
              )}
              <button onClick={() => open(v.threadId)}>{uiText("Execution log")}</button>
              {v.reviewThreadId && (
                <button className="ml-3" onClick={() => open(v.reviewThreadId)}>
                  {uiText("Review log")}
                </button>
              )}
            </div>
          ))}
          {j.originThreadId && (
            <button
              className={styles["cd-btn"]}
              data-tone="tertiary"
              onClick={() => open(j.originThreadId)}
            >
              {uiText("Original chat")} ›
            </button>
          )}
        </details>
        <small>{dateLabel(j.updatedAt)}</small>
        {prior && (
          <button className="block" onClick={() => show(prior)}>
            {uiText("Previous task")} · {taskTitle(prior)} · {taskPhase(prior)}
          </button>
        )}
        {s.workItems.some((w) => w.parentItemId === j.id && !w.reviewForRunId) && (
          <>
            <div className={styles["cd-section"]}>{uiText("Task children")}</div>
            {s.workItems.filter((w) => w.parentItemId === j.id && !w.reviewForRunId).map(jobRow)}
          </>
        )}
      </>
    );
  }
  function results(j: OrgWorkItem) {
    const summary = j.acceptedSummary || j.resultSummary;
    const links = [
      ...new Set(
        [summary, j.reviewSummary, j.evidence, j.reviewEvidence].join(" ").match(URL_PATTERN),
      ),
    ].slice(0, 5);
    return (
      <>
        {finishedWork(j) && (
          <small>
            {j.status === "done" ? (
              <>
                <CheckCircle2 className="inline size-3.5 text-success-foreground" />{" "}
                {uiText("Task approved")}
              </>
            ) : (
              taskPhase(j)
            )}{" "}
            · {dateLabel(j.updatedAt)}
          </small>
        )}
        {!hasResults(j) && (
          <div className="py-6 text-center text-xs text-muted-foreground">
            {uiText("No delivery content yet")}
            <br />
            <button className={styles["cd-btn"]} data-tone="tertiary" onClick={() => setTab(1)}>
              {uiText("See activity")} ›
            </button>
          </div>
        )}
        {summary && (
          <>
            <div className={styles["cd-section"]}>{uiText("Delivery summary")}</div>
            <Clamp text={summary} lines={8} />
          </>
        )}
        {j.reviewSummary && j.reviewSummary !== summary && (
          <>
            <div className={styles["cd-section"]}>{uiText("Task review outcome")}</div>
            <Clamp text={j.reviewSummary} lines={5} />
          </>
        )}
        {links.map((url) => (
          <div className="flex h-[30px] items-center gap-2 text-xs" key={url}>
            <Link size={14} />
            <span className="min-w-0 flex-1 truncate" title={url}>
              {url.split("://")[1]}
            </span>
            <EvidenceText text={url} />
          </div>
        ))}
        {[j.evidence, j.reviewEvidence].map(
          (proof, i) =>
            proof && (
              <details key={i}>
                <summary>{uiText(i ? "Review evidence" : "Delivery evidence")}</summary>
                <div className={styles["cd-proof"]}>
                  <EvidenceText text={proof} />
                </div>
              </details>
            ),
        )}
        {!!j.taskFiles?.worker.length && (
          <>
            <div className={styles["cd-section"]}>{uiText("Delivery files")}</div>
            {j.taskFiles.worker.map((f) => (
              <div key={f} className="flex h-[30px] items-center gap-2">
                <FileText size={14} />
                <span className="truncate">{f}</span>
              </div>
            ))}
          </>
        )}
      </>
    );
  }
  function inspector() {
    return (
      <aside
        key={(item?.id ?? "") + tab}
        className={styles["cd-inspector"]}
        aria-label={uiText("Task inspector")}
      >
        <div className={styles["cd-tabs"]}>
          {tabs.map((label, i) => (
            <button key={label} aria-pressed={tab === i} onClick={() => setTab(i)}>
              {label}
            </button>
          ))}
          <button aria-label={uiText("Hide inspector")} onClick={() => showInspect("off")}>
            <X />
          </button>
        </div>

        <div className={styles["cd-content"]}>
          {item ? (
            tab === 0 ? (
              results(item)
            ) : tab === 1 ? (
              <>
                {item.reviewThreadId && (
                  <button
                    className={styles["cd-btn"]}
                    data-tone="tertiary"
                    onClick={() => open(item.reviewThreadId)}
                  >
                    {uiText("Review conversation")} ›
                  </button>
                )}
                {!history.length && <p>{uiText("Awaiting first report")}</p>}
                {history.slice(0, earlier ? undefined : 12).map((r, i) => (
                  <button
                    key={r.id}
                    className={styles["cd-event"]}
                    data-latest={i === 0 ? item.status : undefined}
                    onClick={() => open(r.threadId)}
                  >
                    <small>
                      {dateLabel(r.reportedAt)} · {bot(r.botId)?.name}{" "}
                      {r.botId === item.reviewerBotId && uiText("Task review")}
                    </small>
                    <span className="line-clamp-2">
                      {r.missing
                        ? uiText("Missing receipt")
                        : r.completed[0] || uiText("No completion notes")}
                    </span>
                  </button>
                ))}
                {!earlier && history.length > 12 && (
                  <button
                    className={styles["cd-btn"]}
                    data-tone="tertiary"
                    onClick={() => setEarlier(true)}
                  >
                    {uiText("Earlier reports").replace("{n}", String(history.length - 12))}
                  </button>
                )}
                <div className={styles["cd-event"]}>
                  <small>
                    {uiText("Task created")} · {dateLabel(item.createdAt)}
                  </small>
                </div>
              </>
            ) : (
              <>
                <div className={styles["cd-section"]}>{uiText("Assignments")}</div>
                {[chief, member, ...(item.reviewerBotId ? [checker] : [])].map((b, i) =>
                  b ? (
                    <button
                      key={["chief", "worker", "reviewer", "owner"][i]}
                      className={styles["cd-row"]}
                      onClick={() => contact(b)}
                    >
                      <Face bot={b} />
                      <span className={styles["cd-fill"]}>
                        <strong>{b.name}</strong>
                        <small>
                          {prettyModelSlug(
                            (i === 1 ? item.workerModel : i === 2 ? item.reviewerModel : null)
                              ?.model ??
                              b.modelSelection?.model ??
                              uiText("Automatic"),
                          )}
                        </small>
                      </span>
                      <small>
                        {[uiText("Coordinator"), uiText("Assignee"), uiText("Reviewer")][i]}
                      </small>
                    </button>
                  ) : null,
                )}
                <div className={styles["cd-section"]}>{uiText("Acceptance criteria")}</div>
                <p>{item.acceptance || uiText("Follow the original requirements")}</p>
                <div className={styles["cd-section"]}>
                  <LockKeyhole />
                  {uiText("Role permissions")}
                </div>
                <p>
                  {member?.authority ||
                    uiText("Existing permissions apply. Assigning a task does not expand them.")}
                </p>
                {requirements(item)}
              </>
            )
          ) : tab === 0 ? (
            <>
              <div className={styles["cd-section"]}>
                {uiText("Recent deliveries")}
                <button
                  onClick={() => {
                    openAll();
                    setFilter(uiText("Completed"));
                  }}
                >
                  {uiText("All")}
                </button>
              </div>
              {recent.slice(0, 3).map((j) => (
                <button className={styles["cd-result"]} key={j.id} onClick={() => show(j)}>
                  <strong>
                    <CheckCircle2 />
                    {taskTitle(j)}
                  </strong>
                  <p>{j.acceptedSummary || j.resultSummary}</p>
                  <small>
                    {bot(j.botId)?.name} · {dateLabel(j.updatedAt)}
                  </small>
                </button>
              ))}
              {!recent.length && <p>{uiText("No accepted deliveries yet")}</p>}
            </>
          ) : tab === 1 ? (
            <>
              <div className={styles["cd-section"]}>
                {uiText("Recent activity")}
                <button onClick={openAll}>{uiText("View all")}</button>
              </div>
              {list.slice(0, 6).map((j) => (
                <button key={j.id} className={styles["cd-event"]} onClick={() => show(j)}>
                  <small>
                    {dateLabel(j.updatedAt)} · {bot(j.botId)?.name}
                  </small>
                  <span>{taskTitle(j)}</span>
                  <small>{taskPhase(j)}</small>
                </button>
              ))}
              {!list.length && (
                <p>{uiText("Progress will appear here when an assistant starts working.")}</p>
              )}
            </>
          ) : (
            <>
              <div className={styles["cd-faces"]}>
                {s.bots.slice(0, 6).map((b) => (
                  <button key={b.id} aria-label={b.name} onClick={() => contact(b)}>
                    <Face bot={b} />
                  </button>
                ))}
              </div>
              {s.bots.map(teamRow)}
              <p>{owner?.authority || uiText("Use existing permissions")}</p>
            </>
          )}
        </div>
      </aside>
    );
  }
  const onlyWaiting = filter === uiText("My action items");
  const showAll = filter === uiText("All");
  const showResults = filter === uiText("New results");
  const match = (value: string) =>
    value.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const visible = showAll
    ? list
    : filter === uiText("Completed")
      ? done
      : filter === uiText("In progress")
        ? active
        : [];
  const matches = (j: OrgWorkItem) =>
    matchesTask(j, search, s, projects.find((p) => p.id === j.projectId)?.title);
  const filtered = search.trim() ? visible.filter(matches) : visible;
  const links = (
    showResults
      ? inbox.results
      : onlyWaiting
        ? queue
        : showAll
          ? queue.filter((q) => !list.some((j) => j.id === entryTask(q)))
          : []
  ).filter(
    (q) =>
      inScope(q) &&
      (match(q.title) ||
        match(q.row?.thread.title ?? "") ||
        (q.itemId && list.some((j) => j.id === entryTask(q) && matches(j)))),
  );
  if (panel.decisionId && onlyWaiting)
    links.sort(
      (a, b) =>
        Number(b.signal?.decision?.id === panel.decisionId) -
        Number(a.signal?.decision?.id === panel.decisionId),
    );
  const conversations =
    showAll || filter === uiText("In progress")
      ? general.filter((r) => match(r.thread.title ?? ""))
      : [];
  return (
    <div
      className={styles["chief-desk"]}
      data-orca-command-overlay=""
      ref={chiefSurface}
      data-workdesk-page="chief"
      data-inspect={inspect}
      data-chief-owner={owner?.id}
      data-task-view={item ? "" : undefined}
    >
      <div data-chief-toolbar="" className={styles["cd-top"]}>
        <SidebarTrigger />
        <button aria-label={uiText("Back to previous view")} onClick={back}>
          <ChevronLeft />
        </button>
        {owner && !all && !item ? (
          <WorkdeskBotHeader bot={owner} model={null} desk />
        ) : (
          <strong title={item ? taskTitle(item) : undefined} className={styles["cd-fill"]}>
            {item ? taskTitle(item) : uiText("All tasks")}
          </strong>
        )}
        {item && (
          <>
            <small>
              {projects.find((p) => p.id === item.projectId)?.title} · {member?.name}
            </small>
            {phase(item)}
          </>
        )}
        <QuotaTopbar />
        {owner && !owner.isChief && !item && (
          <button
            data-direct-assistant={owner.id}
            aria-label={uiText("Chat with assistant")}
            onClick={() => void chat(owner)}
          >
            <MessageCircle />
          </button>
        )}
        {item ? (
          !finishedWork(item) && <Withdraw key={item.id} id={item.id} menu />
        ) : (
          <>
            <button data-all-tasks="" aria-label={uiText("All tasks")} onClick={openAll}>
              <ClipboardList />
            </button>
            <button
              data-assistants=""
              aria-label={uiText("Assistants and team")}
              onClick={() => switchPanel({ kind: "team" })}
            >
              <BotIcon />
            </button>
          </>
        )}
        <button
          aria-label={uiText("Task inspector")}
          onClick={() =>
            showInspect(
              inspect === "open" ||
                (inspect === "auto" && (layout.current?.clientWidth ?? 0) >= 875)
                ? "off"
                : "open",
            )
          }
        >
          <PanelRight />
        </button>
        <button aria-label={uiText("Return to chat")} onClick={() => switchPanel(null)}>
          <X />
        </button>
      </div>
      <div ref={layout} className={styles["cd-layout"]}>
        <main>
          {item ? (
            <ChiefTaskStateBar
              key={item.id}
              id={item.id}
              model={stateBarModel(
                item,
                current,
                openDecisions.length,
                bot(current?.botId)?.name ?? member?.name ?? "",
                prior,
              )}
              prior={prior ? () => show(prior) : undefined}
              focus={(prompt) => taskComposer.current?.(prompt)}
              decision={decision}
              accept={current && renderDecision(current, false, true)}
              expanded={sheet}
              toggle={() => setSheet(!sheet)}
            />
          ) : (
            <div className={styles["cd-scroll"]} ref={view}>
              <div className={styles["cd-column"]}>
                {!live && <p role="status">{error || uiText("Loading task log")}</p>}
                {!item &&
                  alerts.map(({ bot: b, used, cap }) => (
                    <p key={b.id} role="status" className="mb-2 text-xs text-muted-foreground">
                      {b.name} ·{" "}
                      {used >= cap ? uiText("Daily budget reached") : uiText("Near daily budget")} ·
                      ${used.toFixed(2)} / ${cap.toFixed(2)}
                    </p>
                  ))}
                {selected ? (
                  <p role="status">{uiText("Loading task log")}</p>
                ) : all ? (
                  <>
                    <div className={styles["cd-section"]}>
                      <h1>{uiText("All tasks")}</h1>
                      <button data-chief-assign="" onClick={assign}>
                        <Plus />
                        {uiText("Assign a new goal")}
                      </button>
                    </div>
                    <input
                      type="search"
                      data-chief-search=""
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      aria-label={uiText("Search projects, people, requirements and evidence")}
                      placeholder={uiText("Search projects, people, requirements and evidence")}
                      className="mb-3 w-full rounded-xl border border-border/70 bg-background px-3 py-2 text-stardust-body focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
                    />
                    <div className={styles["cd-tabs"]}>
                      {[
                        uiText("All"),
                        uiText("My action items"),
                        uiText("In progress"),
                        ...(inbox.results.length || showResults ? [uiText("New results")] : []),
                        uiText("Completed"),
                      ].map((k) => (
                        <button
                          key={k}
                          aria-pressed={filter === k}
                          onClick={() => setFilter(k)}
                          data-inbox-count={
                            k === uiText("My action items") ? queue.length : undefined
                          }
                        >
                          {k}
                          {k === uiText("My action items") ? " " + queue.length : ""}
                        </button>
                      ))}
                    </div>
                    {links.map((q) => {
                      const choice = q.signal?.decision;
                      if (choice && !q.itemId) return renderDecision(choice);
                      const work = s.workItems.find((j) => j.id === entryTask(q));
                      const source =
                        work &&
                        [
                          projects.find((p) => p.id === work.projectId)?.title,
                          bot(work.botId)?.name,
                        ]
                          .filter(Boolean)
                          .join(" · ");
                      const subtitle =
                        work && choice?.id.startsWith("org-accept:")
                          ? source
                          : work
                            ? q.title
                            : q.signal?.title;
                      return (
                        <button
                          key={q.id}
                          data-inbox-link={q.id}
                          className={styles["cd-row"]}
                          onClick={() => (work ? show(work, choice?.id) : openInbox(q))}
                        >
                          <Inbox />
                          <span className={styles["cd-fill"]}>
                            <strong>{work?.title ?? q.title}</strong>
                            {subtitle && subtitle !== (work?.title ?? q.title) && (
                              <small>{subtitle}</small>
                            )}
                          </span>
                          {showResults ? uiText("New results") : judgmentLabel(q.tag)}
                          <ChevronRight />
                        </button>
                      );
                    })}
                    {conversations.map((r) => (
                      <button
                        key={r.key}
                        className={styles["cd-row"]}
                        onClick={() => openThread(r.thread.id, r.thread.environmentId)}
                      >
                        <MessageCircle />
                        <span className={styles["cd-fill"]}>
                          <strong>{r.thread.title}</strong>
                          <small>{uiText("Running conversation · Unassigned")}</small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
                    {filtered.map(jobRow)}
                    {!links.length && !conversations.length && !filtered.length && (
                      <p>{uiText("No matching team tasks.")}</p>
                    )}
                  </>
                ) : (
                  home()
                )}
              </div>
            </div>
          )}
          {item?.threadId && env && !item.awaitingPredecessor ? (
            <div className="flex min-h-0 flex-1 flex-col" data-task-chat={item.threadId}>
              <ConnectedThreadPane
                key={item.threadId}
                viaEnvironmentId={env}
                threadRef={scopeThreadRef(env, ThreadId.make(item.threadId))}
              />
            </div>
          ) : item ? (
            <p className="m-auto" role="status">
              {taskTitle(item)} · {taskPhase(item)}
            </p>
          ) : null}
        </main>
        {inspect !== "off" && inspector()}
      </div>
    </div>
  );
}

function Clamp({ text, lines }: { text: string; lines: number }) {
  const [expanded, setExpanded] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const p = ref.current;
    if (!p || expanded) return;
    const observer = new ResizeObserver(() => setOverflow(p.scrollHeight > p.clientHeight + 1));
    observer.observe(p);
    return () => observer.disconnect();
  }, [expanded, text]);
  return (
    <>
      <p
        ref={ref}
        className="whitespace-pre-wrap"
        style={
          expanded
            ? {}
            : {
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: lines,
                overflow: "hidden",
              }
        }
      >
        {text}
      </p>
      {overflow && (
        <button
          className={styles["cd-btn"]}
          data-tone="tertiary"
          onClick={() => setExpanded(!expanded)}
        >
          {uiText(expanded ? "Task collapse" : "Task expand")}
        </button>
      )}
    </>
  );
}
