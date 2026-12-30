import type { OrgDispatchInput, OrgSnapshot, OrgWorkItem } from "@t3tools/contracts";
import { uiText } from "../../i18n";
import { chooseRole, finishedWork } from "./chiefDeskLogic";

type Project = { readonly id: string; readonly title: string };
export type ChiefRow = {
  readonly project: Project;
  readonly worker: string;
  readonly reviewer: string;
  readonly input: OrgDispatchInput;
  readonly afterRow?: number;
  readonly reference?: OrgWorkItem;
  readonly previous?: OrgWorkItem;
  readonly existing?: OrgWorkItem;
  readonly lastClosedId?: string;
};
export type ChiefPlan = {
  readonly rows: readonly ChiefRow[];
  readonly shared?: string;
  readonly singleProject?: boolean;
  readonly issue?: "project" | "role" | "target" | "long";
};
export const canAmend = (w: OrgWorkItem) =>
  !w.awaitingPredecessor &&
  !!w.threadId &&
  !!w.reviewerBotId &&
  !!w.workerModel &&
  !!w.reviewerModel &&
  !w.parentItemId &&
  !w.dutyId &&
  !finishedWork(w);

// Planning is pure. The intake checks eligibility separately before submitting any row.
const question =
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Matches user input, not UI copy.
  /[?？]|^(?:为什么|如何|能否|可不可以|能不能|你觉得|请问|看看|聊聊|解释|假如|如果|讨论)|先别做|先别改|只讨论|仅讨论|不要执行|先不执行|别派工|先别派|不要派/i;
const action =
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Matches user input, not UI copy.
  /接着|继续|续写|整理|起草|分析|列出|总结|检查|规划|交办|交给|派给|安排|帮我|做一下|做个|做一|请.{0,20}(检查|写|改|做)|给.{1,50}(做|写|检查|打包|构建)|写一|生成|制作|构建|打包|巡检|修复|调研|设计|\b(build|write|assign|audit|fix|design|draft|summarize)\b/i;
const change =
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Matches user input, not UI copy.
  /改为|改成|改到|换成|变为|只改|补充要求|更新要求|改一下|调整为|转告|\b(change|amend|instead)\b/i;
// Explicit scope persists across sentences. A constraint like "read only" by
// itself must not move subsequent project-specific details to every project.
const sharedScope =
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Matches user input, not UI copy.
  /^(?:(?:以上)?[二两三四五六七八九十0-9]+(?:项|个项目|个任务)(?=都|均|各|全部|一律|统一|只|共同|要求|[:：]|$)|以上(?:项目|任务|各项)|(?:所有|全部|每个)(?:项目|任务|执行人|复核人)|各项|每项|(?:共同|公共|统一)(?:约束|要求|规则))/;
const globalLimit =
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Matches user input, not UI copy.
  /^(?:三项|两项|以上|各项|所有|全部|都|均|每项|只做|仅做|不发布|先别发布|不要发布|不得|禁止|不对外|只读|预算|仅限)/;
const terms = (s: string) => s.trim().toLocaleLowerCase();
export function makeChiefPlan(
  text: string,
  projects: readonly Project[],
  snapshot: OrgSnapshot,
  origin?: string,
  explicit?: OrgWorkItem,
): ChiefPlan | null {
  // An execution thread is already routed. Only a separate planning conversation
  // may replace an assignment, even when the follow-up contains change verbs.
  if (explicit || (origin && snapshot.workItems.some((w) => w.threadId === origin))) return null;
  return planAssignment(text, projects, snapshot, origin);
}

function planAssignment(
  text: string,
  projects: readonly Project[],
  snapshot: OrgSnapshot,
  origin?: string,
  explicit?: OrgWorkItem,
): ChiefPlan | null {
  const raw = text.trim();
  if (
    !raw ||
    raw.startsWith("/") ||
    question.test(raw) ||
    // Replacing a worker assignment also cancels its reviewer. A normal
    // follow-up ("continue with C") must remain in the existing conversation.
    (!change.test(raw) && (explicit || !action.test(raw)))
  )
    return null;
  if (raw.length > 20000) return { rows: [], issue: "long" };
  const live = projects.filter((p) => p.title.trim());
  // Prefer the longest project name at each occurrence, retaining ties for disambiguation.
  const hits = (part: string) => {
    const value = terms(part);
    const found = new Set<Project>();
    for (let offset = 0; offset < value.length;) {
      const matches = live.filter((p) => value.startsWith(terms(p.title), offset));
      const longest = Math.max(1, ...matches.map((p) => terms(p.title).length));
      for (const match of matches) if (terms(match.title).length === longest) found.add(match);
      offset += longest;
    }
    return [...found];
  };
  const targets = hits(raw);
  const rows: ChiefRow[] = [];
  if (!explicit && change.test(raw) && targets.length > 1) {
    // A list of names followed by one common change. Reject mixed or ambiguous briefs.
    // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
    const marker = /(?:统一|一起|全部|都|共同)(?=改为|改成|换成|调整为|补充要求|更新要求)/.exec(
      raw,
    );
    if (!marker || targets.length > 10) return { rows: [], issue: "target" };
    let names = terms(raw.slice(0, marker.index));
    for (const p of targets.toSorted((a, b) => b.title.length - a.title.length)) {
      if (!names.includes(terms(p.title))) return { rows: [], issue: "target" };
      names = names.replace(terms(p.title), "");
    }
    // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
    if (names.replace(/^(?:请)?(?:把|将|给)?/, "").replace(/[、，,和与及\s]/g, ""))
      return { rows: [], issue: "target" };
    const sharedChange = raw.slice(marker.index + marker[0].length);
    if (hits(sharedChange).length) return { rows: [], issue: "target" };
    for (const project of targets) {
      const active = snapshot.workItems.filter(
        (w) => w.projectId === project.id && !w.parentItemId && !w.dutyId && !finishedWork(w),
      );
      if (active.length !== 1 || !canAmend(active[0]!)) return { rows: [], issue: "target" };
      const plan = planAssignment(
        project.title + " " + sharedChange,
        projects,
        snapshot,
        origin,
        active[0],
      );
      if (!plan?.rows[0]) return { rows: [], issue: plan?.issue ?? "target" };
      rows.push(plan.rows[0]);
    }
    return { rows };
  }
  if (explicit || change.test(raw)) {
    const choices = explicit
      ? [explicit]
      : snapshot.workItems.filter(
          (w) =>
            canAmend(w) &&
            (targets.length
              ? targets.some((p) => p.id === w.projectId)
              : !!origin && w.originThreadId === origin),
        );
    const item = choices[0];
    if (
      !item ||
      !canAmend(item) ||
      choices.length !== 1 ||
      targets.length > 1 ||
      (targets.length === 1 && targets[0]?.id !== item.projectId)
    )
      return { rows: [], issue: "target" };
    const project = live.find((p) => p.id === item.projectId);
    if (!project) return { rows: [], issue: "project" };
    const worker = snapshot.bots.find((b) => b.id === item.botId);
    const reviewer = snapshot.bots.find((b) => b.id === item.reviewerBotId);
    if (
      !worker ||
      !reviewer ||
      [worker, reviewer].some((b) => b.projectIds.length && !b.projectIds.includes(item.projectId))
    )
      return { rows: [], issue: "role" };
    // Preserve scope and previous constraints. Display exactly what both roles will get.
    const addition =
      "\n\n" +
      uiText(
        "Latest change (supersedes conflicting instructions within the original permissions)",
      ) +
      "\n" +
      raw;
    const repeated = item.goal.endsWith(addition);
    const goal = repeated ? item.goal : item.goal + addition;
    if (goal.length > 20000) return { rows: [], issue: "long" };
    rows.push({
      project,
      worker: worker.name,
      reviewer: reviewer.name,
      previous: item,
      ...(repeated ? { existing: item } : {}),
      input: {
        botId: item.botId,
        projectId: item.projectId,
        kind: "task",
        modelSelection: null,
        reviewerBotId: reviewer.id,
        text: goal,
        acceptance: item.acceptance ?? "Verify all requirements against the latest evidence.",
        amend: { itemId: item.id, expectedThreadId: item.threadId! },
        ...(origin && (!item.originThreadId || item.originThreadId === origin)
          ? { originThreadId: origin }
          : {}),
      },
    });
    return { rows };
  }
  if (!targets.length) return origin && action.test(raw) ? { rows: [], issue: "project" } : null;
  const groups = new Map<string, { project: Project; parts: string[] }>();
  const shared: string[] = [];
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
  const serial = /[，,。；;\n]\s*(?:验收(?:通过)?后再?|通过后再|然后|再)(?=.)/;
  if (targets.length === 1) {
    const parts = raw
      .split(/[，,。；;\n]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const tail = parts.findIndex((part, i) => i > 0 && sharedScope.test(part));
    const steps = tail > 0 && serial.test(raw) ? parts.slice(0, tail).join("，") : raw;
    if (tail > 0 && serial.test(raw)) shared.push(...parts.slice(tail));
    groups.set(targets[0]!.id, { project: targets[0]!, parts: [steps] });
  } else {
    let group: { project: Project; parts: string[] } | undefined;
    for (const part of raw
      .split(/[，,。；;\n]+/)
      .map((x) => x.trim())
      .filter(Boolean)) {
      const exact = hits(part);
      if (exact.length > 1) return { rows: [], issue: "project" };
      if (exact.length) {
        const project = exact[0]!;
        group = groups.get(project.id) ?? { project, parts: [] };
        groups.set(project.id, group);
      } else {
        if (sharedScope.test(part)) group = undefined;
        if (!group || globalLimit.test(part)) {
          shared.push(part);
          continue;
        }
      }
      group.parts.push(part);
    }
  }
  if (groups.size !== targets.length || groups.size > 10) return { rows: [], issue: "project" };
  for (const { project, parts } of groups.values()) {
    const brief = parts.join("，");
    // Split only explicit sequences, never infer a dependency from mere adjacency.
    // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
    const afterPrior = /^(?:验收(?:通过)?后再?|通过后再)/.test(brief);
    if (afterPrior && !rows.length) return { rows: [], issue: "target" };
    // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
    const steps = /先|验收(?:通过)?后/.test(brief) ? brief.split(serial) : [brief];
    // Keep instructions that may apply to both steps in one brief unless scoped explicitly.
    if (
      steps.length > 1 &&
      // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
      /不许|不能|只读|不得|不要|禁止|仅限|不发布|不联网|预算|文件|\.txt|\.md|\.csv/.test(brief)
    )
      return { rows: [], issue: "target" };
    for (const [n, step] of steps.entries()) {
      if (rows.length >= 10) return { rows: [], issue: "long" };
      const afterRow = n > 0 || afterPrior ? rows.length - 1 : undefined;
      // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
      const useLast = /沿用上次验收|接着|基于上次验收|继续|续写/.test(step);
      const history = snapshot.workItems
        .filter((x) => x.projectId === project.id && !x.parentItemId && !x.dutyId)
        .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const lastClosedId = history.find(finishedWork)?.id;
      if (useLast && history.some((item) => !finishedWork(item)))
        return { rows: [], issue: "target" };
      const reference = useLast
        ? snapshot.workItems
            .filter(
              (x) =>
                x.projectId === project.id &&
                !x.dutyId &&
                x.status === "done" &&
                x.threadId &&
                !x.parentItemId &&
                x.reviewerBotId &&
                x.reviewEvidence &&
                x.resultSummary,
            )
            .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
        : undefined;
      if (useLast && (!reference || afterRow !== undefined)) return { rows: [], issue: "target" };
      const task = [step.trim(), shared.join("，")].filter(Boolean).join("\n");
      if (rows.some((row) => row.project.id === project.id && row.input.text === task))
        return { rows: [], issue: "target" };
      if (task.length > 20000) return { rows: [], issue: "long" };
      const worker =
        chooseRole(snapshot.bots, step) ??
        (reference ? snapshot.bots.find((b) => b.id === reference.botId) : undefined);
      const allowed = (b: OrgSnapshot["bots"][number]) =>
        !b.projectIds.length || b.projectIds.includes(project.id);
      const other = snapshot.bots.filter((b) => b.id !== worker?.id && allowed(b));
      const reviewer =
        other.find((b) => b.id === "bot-radar") ?? other.find((b) => b.isChief) ?? other[0];
      if (!worker || !reviewer || !allowed(worker))
        return { rows: [], issue: "role", singleProject: groups.size === 1 && steps.length === 1 };
      const existing = snapshot.workItems.find(
        (w) =>
          w.projectId === project.id &&
          !w.parentItemId &&
          !finishedWork(w) &&
          w.goal.trim() === task,
      );
      if (afterRow !== undefined) {
        const predecessor = rows[afterRow]!;
        if (
          (predecessor.input.text === task && predecessor.project.id === project.id) ||
          (predecessor.existing &&
            (!predecessor.existing.threadId ||
              !predecessor.existing.reviewerBotId ||
              predecessor.existing.status === "blocked")) ||
          (existing &&
            (!predecessor.existing ||
              existing.dependsOn?.expectedThreadId !== predecessor.existing.threadId))
        )
          return { rows: [], issue: "target" };
      }
      if (existing && reference && existing.dependsOn?.expectedThreadId !== reference.threadId)
        return { rows: [], issue: "target" };
      rows.push({
        project,
        ...(afterRow !== undefined ? { afterRow } : {}),
        ...(reference ? { reference } : {}),
        ...(lastClosedId ? { lastClosedId } : {}),
        worker: worker.name,
        reviewer: reviewer.name,
        ...(existing ? { existing } : {}),
        input: {
          kind: "task",
          ...(reference
            ? { dependsOn: { itemId: reference.id, expectedThreadId: reference.threadId! } }
            : {}),
          botId: worker.id,
          projectId: project.id,
          text: task,
          modelSelection: null,
          reviewerBotId: reviewer.id,
          ...(origin ? { originThreadId: origin } : {}),
          acceptance: uiText("Verify the latest goal, scope and evidence. Do not publish or pay."),
        },
      });
    }
  }
  return shared.length ? { rows, shared: shared.join("，") } : { rows };
}
