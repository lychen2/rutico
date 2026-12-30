import { beforeEach as beforeLocaleCase } from "vite-plus/test";
import { testUiLocale } from "../../../test/uiLocale";

beforeLocaleCase(() => {
  const locale = testUiLocale("zh-CN");
  return () => locale[Symbol.dispose]();
});
import { expect, it } from "vite-plus/test";
import {
  DEFAULT_SKILL_RULE,
  frequentSkills,
  highlightSegments,
  isPersonalSkillPath,
  readSkillRule,
  recordSkillUse,
  searchSkills,
  skillCategory,
  skillIconKey,
  skillQueryTokens,
  skillRuleSummary,
  skillTitle,
  suggestSkillQuery,
  writeSkillRule,
  type SearchableSkill,
} from "./workdeskSkillsLogic";

const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
};

it("shelves skills by name and description", () => {
  expect(skillCategory("impeccable", "界面设计打磨")).toBe("design");
  expect(skillCategory("wechat-publishing-workflow", null)).toBe("content");
  expect(skillCategory("trading-research-riskctrl", null)).toBe("trading");
  expect(skillCategory("ego-browser", "让模型打开网页")).toBe("computer");
  expect(skillCategory("anthropic-skills:deep-research", null)).toBe("research");
  expect(skillCategory("macos-disk-cleanup", null)).toBe("engineering");
  expect(skillCategory("zzz", null)).toBe("other");
});

it("reads names as titles and keeps display names", () => {
  expect(skillTitle("anthropic-skills:deep-research")).toBe("Deep Research");
  expect(skillTitle("verify")).toBe("Verify");
  expect(skillTitle("x", "公众号发布流程")).toBe("公众号发布流程");
});

it("picks 常用 from real local use only, newest month, installed skills", () => {
  const storage = memory();
  const now = Date.UTC(2026, 11, 5);
  expect(frequentSkills(["a", "b"], 3, now, storage)).toEqual([]);
  recordSkillUse("a", now, storage);
  recordSkillUse("b", now, storage);
  recordSkillUse("b", now, storage);
  recordSkillUse("gone", now, storage);
  recordSkillUse("old", now - 40 * 86_400_000, storage);
  expect(frequentSkills(["a", "b", "old"], 3, now, storage)).toEqual([
    { name: "b", count: 2 },
    { name: "a", count: 1 },
  ]);
});

it("shelves by name before description and reads acronyms", () => {
  expect(skillCategory("cua-driver", "Drive a native GUI app")).toBe("computer");
  expect(skillCategory("verify", "visual check of the change")).toBe("engineering");
  expect(skillCategory("customer-delivery-qa", "visual QA")).toBe("engineering");
  expect(skillCategory("ego-browser", "use when a position on the page…")).toBe("computer");
  expect(skillTitle("ai-image-production-pipeline")).toBe("AI Image Production Pipeline");
  expect(skillTitle("customer-delivery-qa")).toBe("Customer Delivery QA");
});

it("treats the user's skill folders as 我的", () => {
  expect(isPersonalSkillPath(String.raw`D:\Users\Alex\.codex\skills\demo\SKILL.md`)).toBe(true);
  expect(isPersonalSkillPath("c:/users/Alex/project/.agents/skills/demo/SKILL.md")).toBe(false);
  expect(isPersonalSkillPath("/Users/x/.claude/skills/verify/SKILL.md")).toBe(true);
  expect(isPersonalSkillPath("/repo/.claude/plugins/x/skills/y/SKILL.md")).toBe(false);
});

it("does not count a repository's own skill folder as 我的", () => {
  expect(isPersonalSkillPath("/Users/x/Projects/app/.claude/skills/y/SKILL.md")).toBe(false);
});

const SKILLS: SearchableSkill[] = [
  {
    name: "impeccable",
    title: "Impeccable",
    description: "做出有辨识度、可直接上线的前端界面",
    category: "design",
  },
  {
    name: "imagegen",
    title: "Imagegen",
    description: "生成和编辑位图：插图、海报、封面",
    category: "design",
  },
  {
    name: "skill-creator",
    title: "Skill Creator",
    description: "设计并编写新的技能",
    category: "engineering",
  },
  {
    name: "humanizer",
    title: "Humanizer",
    description: "去掉文字里的 AI 味，改成自然口语",
    category: "content",
  },
  {
    name: "anthropic-skills:deep-research",
    title: "Deep Research",
    description: "Cross-source research with citations",
    category: "research",
  },
];

it("finds Chinese words in the category and the description, not only in English names", () => {
  // 设计 is in the 设计与视觉 category name (two skills) and in Skill Creator's description.
  expect(searchSkills(SKILLS, "设计").map((skill) => skill.name)).toEqual([
    "impeccable",
    "imagegen",
    "skill-creator",
  ]);
  expect(searchSkills(SKILLS, "口语").map((skill) => skill.name)).toEqual(["humanizer"]);
  expect(searchSkills(SKILLS, "知识与调研").map((skill) => skill.name)).toEqual([
    "anthropic-skills:deep-research",
  ]);
});

it("matches the title, the invocation name and the description, whatever the case", () => {
  expect(searchSkills(SKILLS, "DEEP").map((skill) => skill.title)).toEqual(["Deep Research"]);
  expect(searchSkills(SKILLS, "$deep-research").map((skill) => skill.title)).toEqual([
    "Deep Research",
  ]);
  expect(searchSkills(SKILLS, "citations").map((skill) => skill.title)).toEqual(["Deep Research"]);
  expect(searchSkills(SKILLS, "ａｉ").map((skill) => skill.name)).toEqual(["humanizer"]);
});

it("needs every word, ranks name before category before description, and shows all for an empty query", () => {
  expect(searchSkills(SKILLS, "设计 技能").map((skill) => skill.name)).toEqual(["skill-creator"]);
  expect(searchSkills(SKILLS, "skill").map((skill) => skill.name)).toEqual([
    "skill-creator",
    "anthropic-skills:deep-research",
  ]);
  const ranked = searchSkills(
    [
      { name: "a", title: "A", description: "生成设计稿", category: "other" },
      { name: "b", title: "设计工具", description: null, category: "other" },
    ],
    "设计",
  );
  expect(ranked.map((skill) => skill.name)).toEqual(["b", "a"]);
  expect(searchSkills(SKILLS, "  ")).toHaveLength(SKILLS.length);
  expect(searchSkills(SKILLS, "没有这个技能")).toEqual([]);
});

it("suggests the longest start of the query that finds something", () => {
  expect(suggestSkillQuery(SKILLS, "设计稿")).toEqual({ query: "设计", count: 3 });
  expect(suggestSkillQuery(SKILLS, "humanxyz")).toEqual({ query: "human", count: 1 });
  expect(suggestSkillQuery(SKILLS, "zzz")).toBeNull();
});

it("marks the matched words, in Chinese and in Latin text", () => {
  expect(skillQueryTokens(" 设计  AI ")).toEqual(["设计", "ai"]);
  expect(highlightSegments("设计并编写新的技能", ["设计"])).toEqual([
    { text: "设计", hit: true },
    { text: "并编写新的技能", hit: false },
  ]);
  expect(highlightSegments("Deep Research", ["deep", "arch"])).toEqual([
    { text: "Deep", hit: true },
    { text: " Rese", hit: false },
    { text: "arch", hit: true },
  ]);
  expect(highlightSegments("无关", ["设计"])).toEqual([{ text: "无关", hit: false }]);
  expect(highlightSegments("无关", [])).toEqual([{ text: "无关", hit: false }]);
});

it("keeps each skill's rule on this machine and falls back to the defaults", () => {
  const storage = memory();
  expect(readSkillRule("pdf", storage)).toEqual(DEFAULT_SKILL_RULE);
  writeSkillRule("pdf", { trigger: "manual" }, storage);
  writeSkillRule("pdf", { enabled: false }, storage);
  expect(readSkillRule("pdf", storage)).toEqual({
    enabled: false,
    trigger: "manual",
    scope: "all",
  });
  expect(readSkillRule("other", storage)).toEqual(DEFAULT_SKILL_RULE);
  storage.setItem("stardust.skillRules.v1", "{not json");
  expect(readSkillRule("pdf", storage)).toEqual(DEFAULT_SKILL_RULE);
  storage.setItem(
    "stardust.skillRules.v1",
    JSON.stringify({ pdf: { enabled: "no", trigger: "x", scope: 3 } }),
  );
  expect(readSkillRule("pdf", storage)).toEqual(DEFAULT_SKILL_RULE);
  expect(skillRuleSummary(DEFAULT_SKILL_RULE, "所有项目")).toBe("自动 · 所有项目");
  expect(skillRuleSummary({ ...DEFAULT_SKILL_RULE, trigger: "manual" }, "星尘")).toBe(
    "手动 · 星尘",
  );
  expect(skillRuleSummary({ ...DEFAULT_SKILL_RULE, enabled: false }, "星尘")).toBe("已关闭");
});

it("gives every skill one plain icon, by a telling word first and its shelf second", () => {
  expect(skillIconKey("imagegen", "design")).toBe("image");
  expect(skillIconKey("remotion-video", "design")).toBe("film");
  expect(skillIconKey("pdf", "research")).toBe("file");
  expect(skillIconKey("impeccable", "design")).toBe("sparkles");
  expect(skillIconKey("zzz", "other")).toBe("shapes");
  expect(skillIconKey("design-tokens", "design")).toBe("layers");
  expect(skillIconKey("portfolio-review", "trading")).toBe("trend");
  expect(skillIconKey("code-review", "engineering")).toBe("branch");
  expect(skillIconKey("x-thread", "content")).toBe("hash");
});
