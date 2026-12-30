import { deskText } from "./deskText";
/**
 * The 技能 page's plain logic: which shelf a skill sits on, its readable title, and the local
 * usage tally that picks the 常用 cards. No React here, so it is tested on its own.
 */

export type SkillCategory =
  | "design"
  | "content"
  | "trading"
  | "computer"
  | "research"
  | "engineering"
  | "other";

export const SKILL_CATEGORIES: ReadonlyArray<{
  readonly id: SkillCategory;
  readonly label: string;
  readonly glyph: string;
}> = [
  { id: "design", get label() { return deskText("设计与视觉", "Design and visuals"); }, glyph: "✦" },
  { id: "content", get label() { return deskText("内容与发布", "Content and publishing"); }, glyph: "✎" },
  { id: "trading", get label() { return deskText("交易与投资", "Trading and investing"); }, glyph: "↗" },
  { id: "computer", get label() { return deskText("浏览器与电脑", "Browser and desktop"); }, glyph: "◎" },
  { id: "research", get label() { return deskText("知识与调研", "Knowledge and research"); }, glyph: "◧" },
  { id: "engineering", get label() { return deskText("工程与运维", "Engineering and operations"); }, glyph: "⚙" },
  { id: "other", get label() { return deskText("其他", "Other"); }, glyph: "∗" },
];

// First match wins. The name is tried before the description: a description mentions many
// things ("GUI", "visual check"), the name says what the skill is for.
const RULES: ReadonlyArray<readonly [SkillCategory, RegExp]> = [
  [
    "computer",
    /\b(browser|chrome|gui|computer use|cua|screenshot|desktop app|click)\b|浏览器|网页|截图|点击|电脑|桌面应用/i,
  ],
  [
    "trading",
    /\b(trad(e|es|ing)|portfolio|stocks?|invest(ing|ment)?|equit(y|ies)|hk stock)\b|持仓|交易|仓位|止损|股票|投资|行情|补仓|港股/i,
  ],
  [
    "content",
    /\b(wechat|publish(ing)?|article|blog|newsletter|tweet|writing|copywrit\w*|launch video|social|speech|humanizer)\b|公众号|发布|写作|文章|文案|推文|小红书|视频号/i,
  ],
  [
    "design",
    /\b(design|visual|image|images|animat\w*|video|remotion|ui|ux|icons?|logo|figma|motion|illustrat\w*|poster|typography|impeccable|sharpen|imagegen|prompt engineering)\b|设计|视觉|出图|生图|动画|动效|配色|排版|海报|插图|美术/i,
  ],
  [
    "research",
    /\b(research|search|anysearch|news|digest|obsidian|memory|notes?|docs?|knowledge|summar\w*|feedback|radar|council)\b|调研|研究|笔记|知识|新闻|日报|摘要|文档|长文/i,
  ],
  [
    "engineering",
    /\b(code|tests?|verify|deploy|build|git|pr|debug|ops|cleanup|disk|workstation|release|ci|api|sdk|server|qa|delivery|orchestration|sync|policy|security|modernize|install)\b|工程|部署|测试|构建|运维|清理|发版|编排|同步/i,
  ],
];

function firstShelf(text: string): SkillCategory | null {
  for (const [category, pattern] of RULES) if (pattern.test(text)) return category;
  return null;
}

export function skillCategory(name: string, description: string | null): SkillCategory {
  const words = name.replace(/[-_:]+/g, " ");
  return firstShelf(words) ?? (description ? firstShelf(description) : null) ?? "other";
}

const ACRONYMS = new Set([
  "ai",
  "qa",
  "ui",
  "ux",
  "pr",
  "pdf",
  "api",
  "sdk",
  "cli",
  "mcp",
  "asr",
  "ppt",
  "gpt",
  "hk",
  "ip",
  "t3",
  "4k",
]);

/** "anthropic-skills:deep-research" → "Deep Research"; "ai-image" → "AI Image"; display names pass. */
export function skillTitle(name: string, displayName?: string | null): string {
  if (displayName?.trim()) return displayName.trim();
  const base = name.includes(":") ? name.slice(name.lastIndexOf(":") + 1) : name;
  return base
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) =>
      ACRONYMS.has(word.toLowerCase())
        ? word.toUpperCase()
        : /^[a-z]/.test(word)
          ? word[0]!.toUpperCase() + word.slice(1)
          : word,
    )
    .join(" ");
}

/** Skills in the user's own skill folders are 我的, whatever scope the provider reports. */
export function isPersonalSkillPath(path: string): boolean {
  const normalized = path.replaceAll("\\", "/");
  return /^(?:[a-z]:\/users\/[^/]+|\/Users\/[^/]+|\/home\/[^/]+|~)\/\.(claude|codex|agents)\/skills\//i.test(normalized);
}

/** What the composer takes after `$`: the name as the provider lists it. */
export const skillInvocation = (name: string) => `$${name}`;

const USAGE_KEY = "stardust.skillUsage.v1";
const DAY_MS = 86_400_000;
type Usage = Record<string, { readonly count: number; readonly last: number }>;

function readUsage(storage: Pick<Storage, "getItem"> | null): Usage {
  try {
    const raw = storage?.getItem(USAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as Usage) : {};
  } catch {
    return {};
  }
}

const browserStorage = () => (typeof localStorage === "undefined" ? null : localStorage);

/** Counts one use of a skill (picked in the composer's `$` menu or from the 技能 page). */
export function recordSkillUse(
  name: string,
  now = Date.now(),
  storage: Pick<Storage, "getItem" | "setItem"> | null = browserStorage(),
): void {
  if (!storage) return;
  const usage = readUsage(storage);
  const previous = usage[name];
  try {
    storage.setItem(
      USAGE_KEY,
      JSON.stringify({ ...usage, [name]: { count: (previous?.count ?? 0) + 1, last: now } }),
    );
  } catch {
    // A full or blocked storage only loses the 常用 ordering.
  }
}

/**
 * The 常用 cards: the most-used skills of the last 30 days that are still installed, at most
 * `limit`. Empty when nothing has been used, so the page never shows made-up favourites.
 */
export function frequentSkills(
  installed: ReadonlyArray<string>,
  limit = 3,
  now = Date.now(),
  storage: Pick<Storage, "getItem"> | null = browserStorage(),
): Array<{ readonly name: string; readonly count: number }> {
  const usage = readUsage(storage);
  const present = new Set(installed);
  return Object.entries(usage)
    .filter(
      ([name, entry]) => present.has(name) && entry.count > 0 && now - entry.last < 30 * DAY_MS,
    )
    .toSorted(([, a], [, b]) => b.count - a.count || b.last - a.last)
    .slice(0, limit)
    .map(([name, entry]) => ({ name, count: entry.count }));
}

export function skillSourceLabel(
  kind: "app" | "repo" | "project" | "personal" | "system" | "other",
): string {
  switch (kind) {
    case "personal":
      return deskText("我的", "Personal");
    case "app":
      return deskText("插件", "Plugin");
    case "system":
      return deskText("内置", "Built-in");
    case "repo":
    case "project":
      return deskText("项目", "Project");
    default:
      return deskText("其他", "Other");
  }
}

// ── Search ─────────────────────────────────────────────────────────────────────────────────────

export interface SearchableSkill {
  /** The name the provider lists: what follows `$` in the composer. */
  readonly name: string;
  /** The readable title, e.g. "Deep Research". */
  readonly title: string;
  readonly description: string | null;
  readonly category: SkillCategory;
}

/** 技能分类的中文名，搜「设计」时分类也算命中。 */
export const skillCategoryLabel = (category: SkillCategory): string =>
  SKILL_CATEGORIES.find((entry) => entry.id === category)?.label ?? "";

const fold = (text: string) => text.normalize("NFKC").toLowerCase();

/** The words of a query: full-width forms folded, a leading `$` dropped, split on spaces. */
export function skillQueryTokens(query: string): string[] {
  return fold(query)
    .split(/\s+/)
    .map((token) => token.replace(/^\$/, ""))
    .filter(Boolean);
}

/** Lower is better: 0 title, 1 invocation name, 2 category, 3 description. null = no match. */
function fieldRank(skill: SearchableSkill, token: string): number | null {
  if (fold(skill.title).includes(token)) return 0;
  if (fold(skill.name).includes(token)) return 1;
  if (fold(skillCategoryLabel(skill.category)).includes(token)) return 2;
  if (skill.description && fold(skill.description).includes(token)) return 3;
  return null;
}

/**
 * Skills that match every word of the query in their name, invocation name, category or
 * description (Chinese included: it is a plain substring test, so 设计 finds 设计与视觉). Best
 * field first, then the original order.
 */
export function searchSkills<T extends SearchableSkill>(skills: readonly T[], query: string): T[] {
  const tokens = skillQueryTokens(query);
  if (tokens.length === 0) return [...skills];
  const ranked: Array<{ skill: T; rank: number; index: number }> = [];
  skills.forEach((skill, index) => {
    let rank = 0;
    for (const token of tokens) {
      const field = fieldRank(skill, token);
      if (field === null) return;
      rank += field;
    }
    ranked.push({ skill, rank, index });
  });
  return ranked.toSorted((a, b) => a.rank - b.rank || a.index - b.index).map((item) => item.skill);
}

/**
 * When nothing matches, the longest start of the query that does ("设计稿" → "设计"), with how
 * many skills it finds. null when no start of two or more characters matches.
 */
export function suggestSkillQuery<T extends SearchableSkill>(
  skills: readonly T[],
  query: string,
): { readonly query: string; readonly count: number } | null {
  const chars = [...query.trim()];
  for (let length = chars.length - 1; length >= 2; length -= 1) {
    const shorter = chars.slice(0, length).join("");
    const count = searchSkills(skills, shorter).length;
    if (count > 0) return { query: shorter, count };
  }
  return null;
}

export interface HighlightSegment {
  readonly text: string;
  readonly hit: boolean;
}

/** `text` cut into pieces, the ones that contain a query word marked as hits. */
export function highlightSegments(text: string, tokens: readonly string[]): HighlightSegment[] {
  const lowered = fold(text);
  // Folding can change the length (full-width forms, ligatures); then nothing is marked.
  if (lowered.length !== text.length || tokens.length === 0) return [{ text, hit: false }];
  const marked = new Array<boolean>(text.length).fill(false);
  for (const token of tokens) {
    for (let from = lowered.indexOf(token); from !== -1; from = lowered.indexOf(token, from + 1)) {
      marked.fill(true, from, from + token.length);
    }
  }
  const segments: HighlightSegment[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const hit = marked[index]!;
    const last = segments.at(-1);
    if (last && last.hit === hit)
      segments[segments.length - 1] = { text: last.text + text[index], hit };
    else segments.push({ text: text[index]!, hit });
  }
  return segments;
}

// ── Per-skill rules, kept on this machine ───────────────────────────────────────────────────────

export type SkillTrigger = "auto" | "manual";

export interface SkillRule {
  readonly enabled: boolean;
  readonly trigger: SkillTrigger;
  /** "all", or the key of the one project the skill is limited to. */
  readonly scope: string;
}

export const DEFAULT_SKILL_RULE: SkillRule = { enabled: true, trigger: "auto", scope: "all" };
export const SKILL_SCOPE_ALL = "all";

const RULES_KEY = "stardust.skillRules.v1";
type StoredRules = Record<string, Partial<SkillRule>>;

function readStoredRules(storage: Pick<Storage, "getItem"> | null): StoredRules {
  try {
    const raw = storage?.getItem(RULES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as StoredRules)
      : {};
  } catch {
    return {};
  }
}

/** The rule for a skill: what was saved, with anything missing or malformed at its default. */
export function readSkillRule(
  name: string,
  storage: Pick<Storage, "getItem"> | null = browserStorage(),
): SkillRule {
  const saved = readStoredRules(storage)[name];
  return {
    enabled: typeof saved?.enabled === "boolean" ? saved.enabled : DEFAULT_SKILL_RULE.enabled,
    trigger:
      saved?.trigger === "auto" || saved?.trigger === "manual"
        ? saved.trigger
        : DEFAULT_SKILL_RULE.trigger,
    scope: typeof saved?.scope === "string" && saved.scope ? saved.scope : DEFAULT_SKILL_RULE.scope,
  };
}

export function writeSkillRule(
  name: string,
  patch: Partial<SkillRule>,
  storage: Pick<Storage, "getItem" | "setItem"> | null = browserStorage(),
): SkillRule {
  const next = { ...readSkillRule(name, storage), ...patch };
  if (!storage) return next;
  try {
    storage.setItem(RULES_KEY, JSON.stringify({ ...readStoredRules(storage), [name]: next }));
  } catch {
    // A full or blocked storage only loses the choice on the next launch.
  }
  return next;
}

/** 「自动 · 所有项目」, or 「已关闭」 when the skill is off. */
export function skillRuleSummary(rule: SkillRule, scopeLabel: string): string {
  if (!rule.enabled) return deskText("已关闭", "Off");
  return `${rule.trigger === "auto" ? deskText("自动", "Automatic") : deskText("手动", "Manual")} · ${scopeLabel}`;
}

// ── Icons ───────────────────────────────────────────────────────────────────────────────────────

export type SkillIconKey =
  | "sparkles"
  | "image"
  | "film"
  | "pen"
  | "send"
  | "trend"
  | "globe"
  | "cursor"
  | "search"
  | "book"
  | "file"
  | "branch"
  | "wrench"
  | "shapes"
  | "layers"
  | "grid"
  | "plus"
  | "hash"
  | "clock";

const ICON_BY_WORD: ReadonlyArray<readonly [RegExp, SkillIconKey]> = [
  [/token|layer/i, "layers"],
  [/icon[-_ ]?set|grid/i, "grid"],
  [/creator|create\b|new\b/i, "plus"],
  [/thread|hash|tweet/i, "hash"],
  [/timer|clock|remind|schedule/i, "clock"],
  [/image|cover|poster|封面/i, "image"],
  [/video|film|remotion|动画|视频/i, "film"],
  [/pdf|\bfile\b|\bdocs?\b|文档/i, "file"],
  [/wechat|publish|\bsend\b|发布|草稿/i, "send"],
  [/portfolio|market|trad|stock|invest/i, "trend"],
  [/obsidian|notes?\b|笔记|digest|\bread\b/i, "book"],
  [/code[-_ ]?review|\bgit\b|branch|\bpr\b/i, "branch"],
];
const ICON_BY_CATEGORY: Record<SkillCategory, SkillIconKey> = {
  design: "sparkles",
  content: "pen",
  trading: "trend",
  computer: "globe",
  research: "search",
  engineering: "wrench",
  other: "shapes",
};

/** One plain line icon per skill: by a telling word in its name, else by its category. */
export function skillIconKey(name: string, category: SkillCategory): SkillIconKey {
  const base = name.includes(":") ? name.slice(name.lastIndexOf(":") + 1) : name;
  for (const [pattern, key] of ICON_BY_WORD) if (pattern.test(base)) return key;
  if (/browser|chrome|computer|click|cursor/i.test(base))
    return category === "computer" ? "cursor" : "globe";
  return ICON_BY_CATEGORY[category];
}
