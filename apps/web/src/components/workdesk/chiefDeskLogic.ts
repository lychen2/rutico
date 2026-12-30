import { uiText } from "../../i18n";
import type { OrgDecision, OrgBot, OrgSnapshot, OrgWorkItem } from "@t3tools/contracts";

const chiefStatus = () =>
  ({
    queued: uiText("Task queued"),
    running: uiText("In progress"),
    reviewing: uiText("In review"),
    waiting_user: uiText("To confirm"),
    blocked: uiText("Task blocked"),
    done: uiText("Completed"),
    cancelled: uiText("Withdrawn"),
  }) as const;
export const finishedWork = (item: OrgWorkItem) =>
  item.status === "done" || item.status === "cancelled";

export function chiefItems(snapshot: OrgSnapshot, owner?: OrgBot) {
  const visible = new Set<string>();
  const links = new Map<string, Set<string>>();
  for (const item of snapshot.workItems) {
    if (!owner || owner.isChief || item.botId === owner.id || item.reviewerBotId === owner.id)
      visible.add(item.id);
    if (!owner || owner.isChief) continue;
    for (const id of [item.parentItemId, item.dependsOn?.itemId]) {
      if (!id) continue;
      if (!links.has(id)) links.set(id, new Set());
      if (!links.has(item.id)) links.set(item.id, new Set());
      links.get(id)!.add(item.id);
      links.get(item.id)!.add(id);
    }
  }
  // Set iteration visits newly discovered relatives once, even for cyclic legacy links.
  for (const id of visible) for (const other of links.get(id) ?? []) visible.add(other);
  return snapshot.workItems
    .filter((item) => !item.reviewForRunId && visible.has(item.id))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function botReceipts(snapshot: OrgSnapshot, bot: OrgBot, threadId: string) {
  return chiefItems(snapshot, bot)
    .filter((item) => item.originThreadId === threadId || item.status !== "cancelled")
    .sort((a, b) => Number(finishedWork(a)) - Number(finishedWork(b)));
}

export function taskTitle(item: OrgWorkItem) {
  return item.priorVersions?.[0]?.goal.trim().split(/\r?\n/, 1)[0]?.slice(0, 100) || item.title;
}

export function chooseRole(bots: readonly OrgBot[], text: string, owner?: OrgBot) {
  const specialist = bots.filter((x) => !x.isChief);
  // Keyword matching is independent of the interface language.
  const preferred =
    owner && !owner.isChief
      ? owner.id
      : // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Matches user input, not UI copy.
        /安装包|构建|编译|测试版|打包|发版|版本|发布包|程序|代码|修复|\b(?:build|release|package|compile|code)\b/i.test(
            text,
          )
        ? "bot-release"
        : // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Matches user input, not UI copy.
          /方案|草稿|大纲|提纲|摘要|初稿|视觉|界面|动效|动画|配色|排版|原型|选题|文案|文章|公众号|自媒体|视频|推文|\b(?:article|blog|video|design|ui|ux)\b/i.test(
              text,
            )
          ? "bot-media"
          : // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Matches user input, not UI copy.
            /调研|竞品|舆情|巡检|监测|雷达|排查|\b(?:monitor|audit)\b/i.test(text)
            ? "bot-radar"
            : undefined;
  return (
    specialist.find((x) => x.id === preferred) ??
    specialist.find((x) => text.includes(x.name)) ??
    null
  );
}

export function taskPhase(item: OrgWorkItem) {
  if (item.awaitingPredecessor && item.status === "queued") return uiText("Waiting on task");
  if (item.status === "running" && item.revisionCount) return uiText("Revising");

  return chiefStatus()[item.status];
}

export function recordsFor(snapshot: OrgSnapshot, item: OrgWorkItem) {
  const children = new Map<string, OrgWorkItem[]>();
  for (const row of snapshot.workItems) {
    if (!row.parentItemId) continue;
    if (!children.has(row.parentItemId)) children.set(row.parentItemId, []);
    children.get(row.parentItemId)!.push(row);
  }
  const threadIds = new Set<string>();
  const family = new Set([item]);
  for (const row of family) {
    for (const version of [row, ...(row.priorVersions ?? [])]) {
      if (version.threadId) threadIds.add(version.threadId);
      if (version.reviewThreadId) threadIds.add(version.reviewThreadId);
    }
    for (const child of children.get(row.id) ?? []) family.add(child);
  }
  return snapshot.rounds
    .filter((r) => threadIds.has(r.threadId))
    .toSorted((a, b) => b.reportedAt.localeCompare(a.reportedAt));
}

export function matchesTask(
  item: OrgWorkItem,
  query: string,
  snapshot: OrgSnapshot,
  project?: string,
) {
  const tokens = query.toLocaleLowerCase().trim().split(/\s+/);
  if (!tokens[0]) return true;
  const haystack = [
    project,
    item.title,
    item.goal,
    item.acceptance,
    item.resultSummary,
    item.reviewSummary,
    item.evidence,
    item.reviewEvidence,
    item.acceptedSummary,
    item.workerLabel,
    item.workerModel?.model,
    item.reviewerModel?.model,
    ...snapshot.bots
      .filter((b) => b.id === item.botId || b.id === item.reviewerBotId)
      .map((b) => b.name),
    ...(item.priorVersions ?? []).flatMap((v) => [
      v.goal,
      v.resultSummary,
      v.reviewSummary,
      v.evidence,
      v.reviewEvidence,
    ]),
    ...snapshot.decisions.flatMap((d) =>
      d.workItemId === item.id ? [d.question, d.answer?.text] : [],
    ),
  ]
    .filter(Boolean)
    .join("\n")
    .toLocaleLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function budgetAlerts(snapshot: OrgSnapshot) {
  return snapshot.bots.flatMap((bot) => {
    const cap = bot.dailyBudgetUsd;
    if (cap === null) return [];
    const used = snapshot.usage.find((x) => x.botId === bot.id)?.usdToday ?? 0;
    return used >= cap * 0.8 ? [{ bot, used, cap }] : [];
  });
}

export function hasResults(j: OrgWorkItem) {
  return !!(
    j.acceptedSummary ||
    j.resultSummary ||
    j.evidence ||
    j.reviewSummary ||
    j.reviewEvidence ||
    j.taskFiles?.worker?.length
  );
}
export function stateBarModel(
  j: OrgWorkItem,
  d: OrgDecision | undefined,
  count: number,
  name: string,
  prior?: OrgWorkItem,
) {
  if (j.status === "queued" && j.awaitingPredecessor)
    return {
      kind: "prior",
      text: uiText("Waiting for prior task").replace(
        "{task}",
        prior ? taskTitle(prior) : uiText("Previous task"),
      ),
    } as const;
  if (j.status === "blocked")
    return {
      kind: "blocked",
      text: j.resultSummary
        ? uiText("Task stuck") + j.resultSummary.split("\n")[0]
        : uiText("Task needs help"),
    } as const;
  if (j.status !== "waiting_user") return null;
  if (!d) return { kind: "reply", text: uiText("Waiting for reply") } as const;
  if (d.id.startsWith("org-accept:") && d.options.some((o) => o.id === "accept"))
    return {
      kind: "accept",
      text: uiText(j.reviewSummary ? "Reviewed for acceptance" : "Awaiting delivery acceptance"),
    } as const;
  return {
    kind: "answer",
    text:
      name +
      uiText("Needs your call") +
      d.question +
      (count > 1 ? uiText("Decision count").replace("{n}", String(count)) : ""),
  } as const;
}
