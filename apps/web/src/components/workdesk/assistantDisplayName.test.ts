import { chiefExamples } from "./chiefExamples";
import { afterEach, expect, it } from "vite-plus/test";
import { syncCustomLocale } from "../../i18n/customLocale";
import { assistantDisplayName } from "./assistantDisplayName";
import { providerStartupMessage, welcomeStatusMessage } from "../chat/providerStartupMessage";

afterEach(() => syncCustomLocale("en"));

it("only localizes unchanged built-in assistant names", () => {
  const chief = { id: "bot-chief", name: "Muteki" };
  const reviewer = { id: "bot-release", name: "检查助手" };
  syncCustomLocale("en");
  expect(assistantDisplayName(chief)).toBe("Muteki");
  expect(assistantDisplayName({ id: "bot-chief", name: "Muteki 总管家" })).toBe("Muteki");
  expect(assistantDisplayName(reviewer)).toBe("Review assistant");
  expect(assistantDisplayName({ ...chief, name: "Custom" })).toBe("Custom");
  expect(assistantDisplayName({ ...reviewer, id: "custom" })).toBe(reviewer.name);
  syncCustomLocale("zh");
  expect(assistantDisplayName(chief)).toBe("Muteki");
  expect(assistantDisplayName(reviewer)).toBe(reviewer.name);
});

it("explains an early exit without guessing the cause or replacing unrelated failures", () => {
  const message = "Claude Code process exited with code 1 before it started. Check the server logs for the provider's output, then retry the turn.";
  syncCustomLocale("zh");
  expect(providerStartupMessage(message)).toContain("检查网络和账号");
  syncCustomLocale("en");
  expect(providerStartupMessage(message)).toContain("sign-in");
  expect(providerStartupMessage("permission denied")).toBeNull();
});

it("keeps probe diagnostics out of the welcome screen and retains other guidance", () => {
  syncCustomLocale("zh");
  expect(welcomeStatusMessage("Codex app-server provider probe failed: exit 126")).toContain("设置");
  expect(welcomeStatusMessage("Sign in")).toBe("Sign in");
});

it("translates failure summaries and keeps user titles intact", async () => {
  const { localizedReason } = await import("./workdeskInbox");
  syncCustomLocale("en");
  expect(localizedReason("需要查一下原因")).toBe("Check what went wrong");
  expect(localizedReason("请重新登录 · 我的任务")).toBe("Sign in again · 我的任务");
  syncCustomLocale("zh");
  expect(localizedReason("连接中断了")).toBe("连接中断了");
});

it("keeps built-in states bilingual without changing the failure classifier", async () => {
  const { badgeLabel, judgmentLabel, relativeTimeZh } = await import("./workdeskLogic");
  for (const [locale, failed, now, next] of [
    ["en", "Failed", "Just now", "Continue?"],
    ["zh", "失败", "刚刚", "继续？"],
  ] as const) {
    syncCustomLocale(locale);
    expect(badgeLabel({kind:"failed"})).toBe(failed);
    expect(relativeTimeZh(1000, 1001)).toBe(now);
    expect(judgmentLabel("继续？")).toBe(next);
  }
});

it("offers usable draft-only examples with a renamed or removed reviewer", () => {
  syncCustomLocale("zh");
  const examples = chiefExamples({ id: "bot-release", name: "检查助手" });
  expect(examples[0]?.label).toBe("写一段自我介绍，再让检查助手挑毛病");
  expect(examples[0]?.prompt).toContain("虚构人物");
  expect(examples[2]?.prompt.endsWith("我的想法：")).toBe(true);
  expect(chiefExamples({ id: "bot-release", name: "小查" })[0]?.prompt).toContain("「小查」");
  expect(chiefExamples()[0]?.prompt).toContain("派一个单独的任务");
  syncCustomLocale("en");
  expect(chiefExamples()[0]?.prompt).toContain("fictional example");
  expect(chiefExamples()[2]?.prompt.endsWith("My idea: ")).toBe(true);
});
