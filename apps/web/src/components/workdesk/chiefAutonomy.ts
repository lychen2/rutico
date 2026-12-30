import { orgSensitive } from "@t3tools/contracts";
import { uiText } from "../../i18n";
import type { OrgAssignment, OrgDispatchInput, OrgWorkItem } from "@t3tools/contracts";
import type { ChiefPlan } from "./chiefPlan";

type Project = { readonly id: string; readonly title: string };
const key = (s: string) => s.trim().normalize("NFKC").toLowerCase();
// oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Grammar for explicit local project creation.
const create = /^(?:请|帮我)?(?:新建|创建)(?:本地)?项目[：:\s]+([^；;。\n]+)[；;。\n]+(.+)$/su;
const protectedAction =
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
  /发布|上传|外发|发送|推送|删除|移除|清空|覆盖|清理|付费|充值|花费|购买|付款|下单|预算|调用|登录|授权|密码|密钥|部署|上线|安装|执行命令|运行脚本|转账|提交|永久|定时|每天|每日|每周|自动化|监控|巡查|导出|读文件|联网|发到|发给|启用|停用|共享|改权限|git\b|publish|purchase|send|upload|deploy|delete|pay\b|install|password|https?:|[/\\`$@]|\.[a-z]{2,}\b/iu;
const draftAction =
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
  /写|起草|整理|设计|生成|制作|拟定|规划|列出|总结|梳理|调研|检查|分析|做一|做个|改为|改成|修改|优化|补充|继续|接着|续写|design|draft|summarize/iu;
const draftResult =
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
  /草稿|初稿|文案|提纲|方案|建议|分析|摘要|清单|原型|调研|报告|选题|大纲|只读|draft|summary/iu;
const discussion =
  // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
  /[?？]|假如|如果|先别|先不|暂不|能否|是否|不要|别做|讨论|举例|例如|比如|考虑|取消|停止|请问|怎么|如何|不想|不用|不需要|无需|模拟|能不能|可不可以|可以吗|行吗|建议我|^想/iu;

export function creationBrief(text: string) {
  if (
    text.length > 2000 ||
    discussion.test(text) ||
    orgSensitive(text) ||
    protectedAction.test(text)
  )
    return null;
  // Counted batches only match two complete, unambiguous design groups.
  const normalized = text.normalize("NFKC").replace(/\s+/gu, "");
  const counted =
    // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- User input grammar.
    /^(?:请)?(?:帮我)?(?:做|设计|新建|创建)(10|[1-9一二三四五六七八九十])(?:个|款)(?:APP|应用)(?:项目)?[,:。](?:其中|前)?([1-9一二三四五六七八九])(?:个|款)(?:做|用|采用|按)?(苹果|安卓|iOS|Android)(?:类)?(?:的)?(?:设计风格|风格|设计)?[,。](?:另外|剩下|后)?([1-9一二三四五六七八九])(?:个|款)(?:做|用|采用|按)?(苹果|安卓|iOS|Android)(?:类)?(?:的)?(?:设计风格|风格|设计)?[。.]?$/iu.exec(
      normalized,
    );
  if (counted) {
    // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Chinese numeral parsing.
    const count = (n: string) => Number(n) || "零一二三四五六七八九十".indexOf(n);
    const total = count(counted[1]!),
      first = count(counted[2]!);
    // oxlint-disable-next-line t3code/no-hardcoded-ui-han -- Platform identifier.
    const platform = (name: string) => (/苹果|ios/i.test(name) ? "iOS" : "Android");
    const a = platform(counted[3]!),
      b = platform(counted[5]!);
    if (total !== first + count(counted[4]!) || a === b) return null;
    const names = Array.from(
      { length: total },
      (_, i) => (i < first ? a : b) + " App " + String(i + 1).padStart(2, "0"),
    );
    return {
      names,
      goal: uiText("Design a first interface proposal for the named platform. Draft only."),
    };
  }
  const match = create.exec(text.trim());
  if (!match) return null;
  const names = match[1]!.split(/[、,，]/u).map((s) => s.trim().normalize("NFKC"));
  const goal = match[2]!.trim();
  if (
    !names.length ||
    names.length > 10 ||
    new Set(names.map(key)).size !== names.length ||
    names.some((n) => !/^[\p{L}\p{N}][\p{L}\p{N}_ -]{0,47}$/u.test(n)) ||
    names.some((n) => key(goal).includes(key(n))) ||
    !draftAction.test(goal) ||
    !draftResult.test(goal)
  )
    return null;
  return { names, goal };
}

// All projects are checked before the first write. Never adopt an archived project,
// silently disambiguate a title, or turn text into a user-controlled filesystem path.
export async function provision(
  names: readonly string[],
  known: readonly (Project & { archived?: boolean })[],
  add: (title: string) => Promise<Project>,
) {
  const found = names.map((name) => known.filter((p) => key(p.title) === key(name)));
  if (found.some((items) => items.length > 1 || items[0]?.archived)) return null;
  const projects: Project[] = [];
  for (const [i, name] of names.entries()) {
    const project = found[i]![0] ?? (await add(name));
    if (key(project.title) !== key(name) || projects.some((p) => p.id === project.id)) return null;
    projects.push(project);
  }
  return projects;
}

// Only ignore the fixed label inserted by our own amendment formatter.
function hasProtectedGoal(goal: string) {
  const label = uiText(
    "Latest change (supersedes conflicting instructions within the original permissions)",
  );
  return protectedAction.test(goal.replaceAll("\n\n" + label + "\n", "\n"));
}

export function automatic(plan: ChiefPlan, text: string) {
  if (
    plan.issue ||
    !plan.rows.length ||
    plan.rows.length > 10 ||
    text.length > 2000 ||
    discussion.test(text) ||
    orgSensitive(text) ||
    protectedAction.test(text)
  )
    return false;
  return plan.rows.every((row) => {
    const { input, previous } = row;
    return (
      !!(input.originThreadId ?? previous?.originThreadId) &&
      row.afterRow === undefined &&
      !input.allowLocalReceipt &&
      input.kind === "task" &&
      !!input.reviewerBotId &&
      input.botId !== input.reviewerBotId &&
      (!previous || previous.status === "running" || previous.status === "reviewing") &&
      !previous?.taskFiles &&
      !previous?.allowLocalReceipt &&
      (!previous ||
        (previous.originThreadId && previous.originThreadId === input.originThreadId)) &&
      !orgSensitive(input.text, input.acceptance) &&
      !orgSensitive(previous?.goal ?? "", previous?.acceptance) &&
      !hasProtectedGoal(previous?.goal ?? input.text) &&
      draftAction.test(input.text) &&
      draftResult.test(input.text)
    );
  });
}

type Route = (input: OrgDispatchInput) => Promise<OrgAssignment | null>;
type Send = (input: OrgDispatchInput) => Promise<OrgWorkItem | null>;
export async function submitRoutine(
  plan: ChiefPlan,
  text: string,
  route: Route,
  send: Send,
  isCurrent: () => boolean,
) {
  if (!automatic(plan, text)) return "confirm";
  const routes = await Promise.all(plan.rows.map((r) => (r.existing ? null : route(r.input))));
  if (plan.rows.some((r, i) => !r.existing && (!routes[i] || routes[i]?.files))) return "confirm";
  const previous = new Set<string>();
  for (const [i, row] of plan.rows.entries()) {
    if (!isCurrent()) return "cancel";
    if (row.existing) {
      if (
        row.existing.status === "blocked" ||
        row.existing.originThreadId !== row.input.originThreadId
      )
        return "blocked";
      continue;
    }
    const input = row.input;
    // Stable across lost replies, refresh and partial submission. A new acceptance or
    // revision grants a fresh identity. Never silently switch the reviewed version.
    const payload = JSON.stringify([
      input.originThreadId,
      input.projectId,
      input.text,
      input.botId,
      input.reviewerBotId,
      input.amend?.expectedThreadId,
      input.dependsOn?.expectedThreadId,
      row.lastClosedId,
    ]);
    const digest = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload)),
    );
    const dispatchKey =
      "chat-" + Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
    if (!isCurrent() || previous.has(dispatchKey)) return "cancel";
    previous.add(dispatchKey);
    const work = await send({ ...input, assignment: routes[i]!, dispatchKey });
    if (!work || work.status === "blocked" || work.status === "cancelled") return "blocked";
  }
  return "sent";
}
