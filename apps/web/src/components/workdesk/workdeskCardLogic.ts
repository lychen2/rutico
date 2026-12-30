import { deskText } from "./deskText";
import { readCustomLocale } from "../../i18n/customLocale";
import type {
  OrgBot,
  OrgDecision,
  OrgDuty,
  OrgSnapshot,
  OrgWorkItem,
  ScheduledTask,
} from "@t3tools/contracts";

import { threadOrgContext } from "../organization/orgLogic";
import { dutyTime, taskTime } from "./workdeskTeamLogic";

/**
 * The right card's model: what waits on the user and what runs, one line each, and the counts
 * the footer shows (计划 / 已结束 / 自动化) with the rows 「全部 ›」 opens.
 */

/** Whose card it is: a Bot's own conversation, or a work item / plain conversation. */
export type CardScope =
  | { readonly kind: "bot"; readonly bot: OrgBot }
  | { readonly kind: "thread"; readonly threadId: string };

export interface CardRow {
  readonly id: string;
  readonly title: string;
  /** Right-aligned muted state: 「2/3」「约 20 分钟」「拍板」. */
  readonly state: string;
  /** The conversation a click opens, when there is one. */
  readonly threadId: string | null;
  /** Set on 「需要你」 rows that are a decision, so the sheet can open it. */
  readonly decisionId: string | null;
}

export type AutomationRow =
  | {
      readonly kind: "duty";
      readonly id: string;
      readonly duty: OrgDuty;
      readonly title: string;
      readonly time: string;
      readonly active: boolean;
    }
  | {
      readonly kind: "task";
      readonly id: string;
      readonly task: ScheduledTask;
      readonly title: string;
      readonly time: string;
      readonly active: boolean;
    };

export interface CardModel {
  readonly needs: readonly CardRow[];
  readonly running: readonly CardRow[];
  readonly planned: readonly CardRow[];
  readonly ended: readonly CardRow[];
  readonly automations: readonly AutomationRow[];
}

function itemState(item: OrgWorkItem): string {
  if (item.progress) return `${item.progress.done}/${item.progress.total}`;
  return item.workerLabel ?? deskText("在做", "Working");
}

function decisionRow(decision: OrgDecision, snapshot: OrgSnapshot): CardRow {
  const item = decision.workItemId
    ? snapshot.workItems.find((candidate) => candidate.id === decision.workItemId)
    : undefined;
  return {
    id: `decision:${decision.id}`,
    title: item?.title ?? decision.question,
    state: decision.kind === "help" ? deskText("动手", "Action needed") : deskText("拍板", "Decision needed"),
    threadId: decision.threadId ?? item?.threadId ?? null,
    decisionId: decision.id,
  };
}

const byRecent = (a: OrgWorkItem, b: OrgWorkItem) =>
  (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);

export function buildCardModel(input: {
  readonly snapshot: OrgSnapshot;
  readonly scope: CardScope;
  /** Every scheduled task, duties' own wake-up tasks included. */
  readonly tasks: readonly ScheduledTask[];
  readonly nowMs: number;
}): CardModel {
  const { snapshot, scope, nowMs } = input;
  let items: readonly OrgWorkItem[];
  let decisions: readonly OrgDecision[];
  let duties: readonly OrgDuty[];
  let tasks: readonly ScheduledTask[];
  const userTasks = input.tasks.filter((task) => !task.id.startsWith("org-duty:"));
  if (scope.kind === "bot") {
    items = snapshot.workItems.filter((item) => item.botId === scope.bot.id);
    decisions = snapshot.decisions.filter((decision) => decision.botId === scope.bot.id);
    duties = snapshot.duties.filter((duty) => duty.botId === scope.bot.id);
    // The chief looks after the user's own scheduled tasks too.
    tasks = scope.bot.isChief ? userTasks : [];
  } else {
    const context = threadOrgContext(snapshot, scope.threadId);
    items = context?.workItems ?? [];
    decisions = context?.decisions ?? [];
    duties = context?.duty ? [context.duty] : [];
    tasks = userTasks.filter((task) => task.threadId === scope.threadId);
  }
  const openDecisions = decisions.filter((decision) => decision.status === "open");
  const decidedItemIds = new Set(openDecisions.flatMap((decision) => decision.workItemId ?? []));
  const needs: CardRow[] = [
    ...openDecisions.map((decision) => decisionRow(decision, snapshot)),
    ...items
      .filter(
        (item) =>
          (item.status === "waiting_user" || item.status === "blocked") &&
          !decidedItemIds.has(item.id),
      )
      .map((item) => ({
        id: `item:${item.id}`,
        title: item.title,
        state: item.status === "blocked" ? deskText("卡住", "Blocked") : deskText("等你", "Waiting for you"),
        threadId: item.threadId,
        decisionId: null,
      })),
  ];
  const rowOf = (item: OrgWorkItem, state: string): CardRow => ({
    id: `item:${item.id}`,
    title: item.title,
    state,
    threadId: item.threadId,
    decisionId: null,
  });
  const running = items
    .filter((item) => item.status === "running" || item.status === "reviewing")
    .toSorted(byRecent)
    .map((item) => rowOf(item, itemState(item)));
  const planned = items
    .filter((item) => item.status === "queued")
    .toSorted(byRecent)
    .map((item) => rowOf(item, deskText("排队", "Queued")));
  const ended = items
    .filter((item) => item.status === "done" || item.status === "cancelled")
    .toSorted(byRecent)
    .map((item) => rowOf(item, item.status === "done" ? deskText("已交", "Delivered") : deskText("已取消", "Canceled")));
  const automations: AutomationRow[] = [
    ...duties.map((duty) => ({
      kind: "duty" as const,
      id: `duty:${duty.id}`,
      duty,
      title: duty.title,
      time: dutyTime(duty, nowMs),
      active: duty.active,
    })),
    ...tasks.map((task) => ({
      kind: "task" as const,
      id: `task:${task.id}`,
      task,
      title: task.title,
      time: taskTime(task),
      active: task.enabled,
    })),
  ];
  return { needs, running, planned, ended, automations };
}

const BRAND_NUMBERED =
  /^(?:claude|anthropic|codex|openai|gpt|chatgpt|gemini|google|grok|xai|cursor|kiro)\b.*?(\d+)\s*号?$/i;

/**
 * The capsule's short account name. The brand logo already says which provider it is, so a
 * numbered account only shows its number: 「Claude 81 号」 and 「Codex 1」 → 「1 号」. Any other name
 * stays as it is (and truncates), so two unnumbered logins of one provider stay apart. The full
 * name is in the tooltip.
 */
export function shortQuotaName(title: string): string {
  const match = BRAND_NUMBERED.exec(title.trim());
  if (match) return (readCustomLocale() === "en" ? `#${match[1]}` : `${match[1]} 号`);
  return /^ChatGPT\s*[-·]\s*(.+)$/iu.exec(title.trim())?.[1] ?? title;
}
