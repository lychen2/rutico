import { formatShortcutLabel } from "../../keybindings";
import { deskText } from "./deskText";
import { readCustomLocale } from "../../i18n/customLocale";
import { Star } from "lucide-react";
import { uiText } from "../../i18n";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  BookOpenIcon,
  FileCode2Icon,
  EyeIcon,
  MicIcon,
  ListChecksIcon,
  ClockIcon,
  CopyIcon,
  FileTextIcon,
  FilmIcon,
  FolderOpenIcon,
  GitBranchIcon,
  GlobeIcon,
  HashIcon,
  ImageIcon,
  LayersIcon,
  LayoutGridIcon,
  MousePointer2Icon,
  PenLineIcon,
  PlugIcon,
  SearchIcon,
  SendIcon,
  ShapesIcon,
  SparklesIcon,
  SquarePlusIcon,
  TrendingUpIcon,
  WrenchIcon,
  XIcon,
  type IconComponent,
} from "~/components/stardust-icons";
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { EnvironmentId } from "@t3tools/contracts";
import { loadMcpServers, type McpServerSummary } from "../../lib/artifactWallClient";
import { shellEnvironment } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";
import { WorkbenchDisclosure } from "../sidebar/WorkbenchDisclosure";
import { toastManager } from "../ui/toast";
import type { WorkbenchSkill } from "./useWorkdesk";
import {
  SKILL_CATEGORIES,
  SKILL_SCOPE_ALL,
  highlightSegments,
  readSkillRule,
  recordSkillUse,
  searchSkills,
  skillCategory,
  skillCategoryLabel,
  skillIconKey,
  skillInvocation,
  skillQueryTokens,
  skillRuleSummary,
  skillTitle,
  suggestSkillQuery,
  type SkillCategory,
  type SkillIconKey,
  type SkillRule,
} from "./workdeskSkillsLogic";
import "./workdeskSkills.css";

const STARS_KEY = "stardust:skills:stars:v1";
function readStars(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STARS_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((n): n is string => typeof n === "string") : [];
  } catch {
    return [];
  }
}

const ICONS: Record<SkillIconKey, IconComponent> = {
  sparkles: SparklesIcon,
  image: ImageIcon,
  film: FilmIcon,
  pen: PenLineIcon,
  send: SendIcon,
  trend: TrendingUpIcon,
  globe: GlobeIcon,
  cursor: MousePointer2Icon,
  search: SearchIcon,
  book: BookOpenIcon,
  file: FileTextIcon,
  branch: GitBranchIcon,
  wrench: WrenchIcon,
  shapes: ShapesIcon,
  layers: LayersIcon,
  grid: LayoutGridIcon,
  plus: SquarePlusIcon,
  hash: HashIcon,
  clock: ClockIcon,
};

type Entry = WorkbenchSkill & { readonly title: string; readonly category: SkillCategory };
// Prefer concrete actions described by the installed skill over its broad category.
const skillSymbols: readonly (readonly [RegExp, IconComponent, string])[] = [
  [/视觉审查|视觉验收|设计走查|design.review|design.critique|visual.audit/i, EyeIcon, "purple"],
  [/翻译|校对|校读|translat|proofread/i, BookOpenIcon, "green"],
  [/分镜|剪辑|影片|storyboard|video/i, FilmIcon, "amber"],
  [/代码检查|代码审查|code.review|review.code|lint/i, FileCode2Icon, "amber"],
  [/纪要|语音|录音|转写|meeting|transcri/i, MicIcon, "purple"],
  [/行动项|清单|待办|action.items|checklist|todo/i, ListChecksIcon, "green"],
  [/排版|页面布局|网页设计|layout|web.design/i, LayoutGridIcon, "blue"],
  [/润色|撰写|文稿|写作|write|writing|copy.edit/i, PenLineIcon, "blue"],
];

export interface SkillProjectOption {
  readonly key: string;
  readonly title: string;
}

/** `text` with the words of the query marked. */
function Marked({ text, tokens }: { readonly text: string; readonly tokens: readonly string[] }) {
  return highlightSegments(text, tokens).map((segment, index) =>
    segment.hit ? (
      <mark key={index} data-workdesk-skills-mark="">
        {segment.text}
      </mark>
    ) : (
      <Fragment key={index}>{segment.text}</Fragment>
    ),
  );
}

export function WorkdeskSkillsPage({
  skills,
  environmentId,
  projects = [],
  onInserted,
  help,
}: {
  readonly skills: ReadonlyArray<WorkbenchSkill>;
  readonly onInserted?: () => void;
  readonly help?: import("react").ReactNode;
  readonly environmentId: EnvironmentId | null;
  readonly projects?: ReadonlyArray<SkillProjectOption>;
}) {
  const [starred, setStarred] = useState(readStars);
  const [onlyStars, setOnlyStars] = useState(false);
  const toggleStar = (name: string) => {
    const next = starred.includes(name) ? starred.filter((n) => n !== name) : [...starred, name];
    setStarred(next);
    try {
      localStorage.setItem(STARS_KEY, JSON.stringify(next));
    } catch {
      toastManager.add({ type: "error", title: uiText("Could not save favorites") });
    }
  };
  const insert = (entry: Entry) => {
    const targets = document.querySelectorAll<HTMLElement>(
      "[data-desk-window]:has([data-composer-rich-text])",
    );
    if (
      targets.length !== 1 ||
      targets[0]!.dispatchEvent(
        new CustomEvent("stardust-insert-skill", {
          detail: skillInvocation(entry.name),
          cancelable: true,
        }),
      )
    ) {
      toastManager.add({ type: "error", title: uiText("Open a conversation to insert a skill") });
      return;
    }
    recordSkillUse(entry.name);
    onInserted?.();
  };
  const [tab, setTab] = useState<"skills" | "tools">("skills");
  const [query, setQuery] = useState("");
  const [openName, setOpenName] = useState<string | null>(null);
  const [activeName, setActiveName] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, { reportFailure: false });

  const entries = useMemo<Entry[]>(
    () =>
      skills
        .filter((skill) => !onlyStars || starred.includes(skill.name))
        .map((skill) => ({
          ...skill,
          title: skillTitle(skill.name, skill.displayName),
          category: skillCategory(skill.name, skill.description),
        })),
    [skills, onlyStars, starred],
  );
  const tokens = skillQueryTokens(query);
  const searching = tokens.length > 0;
  const results = useMemo(() => searchSkills(entries, query), [entries, query]);
  const groups = useMemo(
    () =>
      SKILL_CATEGORIES.map((category) => ({
        id: category.id,
        label: category.label,
        items: entries.filter((entry) => entry.category === category.id),
      })).filter((group) => group.items.length > 0),
    [entries],
  );
  const visible = searching ? results : groups.flatMap((group) => group.items);
  // While searching, the first match is the one Enter opens until an arrow key moves it.
  const active =
    visible.find((entry) => entry.name === activeName) ?? (searching ? (visible[0] ?? null) : null);
  const suggestion = searching && results.length === 0 ? suggestSkillQuery(entries, query) : null;

  const scopeLabel = (scope: string) =>
    scope === SKILL_SCOPE_ALL
      ? deskText("所有项目", "All projects")
      : (projects.find((project) => project.key === scope)?.title ?? deskText("所有项目", "All projects"));
  const rules = useMemo(
    () => new Map(entries.map((entry) => [entry.name, readSkillRule(entry.name)])),
    [entries],
  );
  const ruleOf = (name: string): SkillRule => rules.get(name) ?? readSkillRule(name);
  const enabledCount = entries.filter((entry) => ruleOf(entry.name).enabled).length;

  // ⌘F finds a skill while this page is open.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds the page's find shortcut while it is mounted
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      event.stopPropagation();
      setTab("skills");
      requestAnimationFrame(() => searchRef.current?.focus());
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  const scrollTo = (name: string) =>
    requestAnimationFrame(() =>
      scrollRef.current
        ?.querySelector(`[data-workdesk-skill="${CSS.escape(name)}"]`)
        ?.scrollIntoView({ block: "nearest" }),
    );
  const clearQuery = () => {
    setQuery("");
    setActiveName(null);
    searchRef.current?.focus();
  };
  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (visible.length === 0) return;
      event.preventDefault();
      const current = visible.findIndex((entry) => entry.name === active?.name);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = visible[current < 0 ? 0 : (current + step + visible.length) % visible.length]!;
      setActiveName(next.name);
      scrollTo(next.name);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (suggestion) setQuery(suggestion.query);
      else if (active) {
        setOpenName(active.name);
        scrollTo(active.name);
      }
    } else if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      clearQuery();
    }
  };

  const copy = async (entry: Entry) => {
    try {
      await navigator.clipboard.writeText(`${skillInvocation(entry.name)} `);
      recordSkillUse(entry.name);
      toastManager.add({
        type: "success",
        title: (readCustomLocale() === "en" ? `Copied ${skillInvocation(entry.name)}. Paste it into the composer to use it.` : `已复制 ${skillInvocation(entry.name)}，粘贴到输入框就能用`),
      });
    } catch {
      toastManager.add({ type: "error", title: deskText("复制失败，请手动输入 $ 加技能名", "Copy failed. Type $ followed by the skill name.") });
    }
  };
  const reveal = async (entry: Entry) => {
    if (!environmentId) return;
    const result = await openInEditor({
      environmentId,
      input: { cwd: entry.path, editor: "file-manager", reveal: true },
    });
    if (result._tag === "Failure")
      toastManager.add({ type: "error", title: deskText("没能在 Finder 里打开", "Could not open Finder") });
  };

  const renderRow = (entry: Entry) => {
    const favorite = starred.includes(entry.name);
    const starLabel = favorite ? uiText("Remove from favorites") : uiText("Add to favorites");
    const rule = ruleOf(entry.name);
    const symbol = skillSymbols.find(([pattern]) => pattern.test(`${entry.title} ${entry.name}`));
    const Icon = symbol?.[1] ?? ICONS[skillIconKey(entry.name, entry.category)];
    const open = openName === entry.name;
    return (
      <li
        key={entry.name}
        data-workdesk-skill-item={entry.name}
        data-skill-category={entry.category}
        data-skill-tint={symbol?.[2]}
      >
        <div
          data-workdesk-skills-row=""
          data-active={active?.name === entry.name ? "" : undefined}
          data-open={open ? "" : undefined}
          data-off={rule.enabled ? undefined : ""}
        >
          <button
            type="button"
            data-workdesk-skill={entry.name}
            aria-expanded={open}
            onClick={() => setOpenName(open ? null : entry.name)}
          >
            <span data-workdesk-skills-icon="" aria-hidden>
              <Icon strokeWidth={1.75} />
            </span>
            <span data-workdesk-skills-text="">
              <span data-workdesk-skills-name="">
                <span>
                  <Marked text={entry.title} tokens={tokens} />
                </span>
                {searching ? (
                  <span data-workdesk-skills-tag="">
                    <Marked text={skillCategoryLabel(entry.category)} tokens={tokens} />
                  </span>
                ) : null}
              </span>
              {entry.description ? (
                <span data-workdesk-skills-desc="">
                  <Marked text={entry.description} tokens={tokens} />
                </span>
              ) : null}
            </span>
            <span data-workdesk-skills-summary="">
              {skillRuleSummary(rule, scopeLabel(rule.scope))}
            </span>
          </button>
          <SharedTooltipTrigger
            label={starLabel}
            render={
              <button
                type="button"
                data-skill-star=""
                aria-label={starLabel}
                aria-pressed={favorite}
                onClick={() => toggleStar(entry.name)}
              >
                <Star
                  aria-hidden
                  size={15}
                  fill={favorite ? "currentColor" : "none"}
                  strokeWidth={1.65}
                />
              </button>
            }
          />
          <button
            type="button"
            data-skill-insert=""
            onClick={() => insert(entry)}
            disabled={!rule.enabled}
            aria-label={uiText("Insert {skill}", { skill: entry.title })}
          >
            {uiText("Insert")}
          </button>
          <span
            role="switch"
            aria-checked={rule.enabled}
            aria-readonly="true"
            aria-label={`${entry.title} ${rule.enabled ? deskText("已开启", "On") : deskText("已关闭", "Off")}`}
            data-workdesk-skills-switch=""
          />
        </div>
        <WorkbenchDisclosure open={open}>
          <dl data-workdesk-skill-detail={entry.name}>
            <dt>{deskText("什么时候用", "When to use")}</dt>
            <dd>
              <span data-workdesk-skills-pill="" data-workdesk-skills-readonly="">
                {rule.trigger === "auto" ? deskText("自动", "Automatic") : deskText("手动", "Manual")}
              </span>
              <span data-workdesk-skills-hint="">
                {rule.trigger === "auto" ? deskText("提到相关内容时自动用", "Use when relevant") : deskText("只在你输入调用名时用", "Only use when named")}
              </span>
            </dd>
            <dt>{deskText("对哪些项目", "Projects")}</dt>
            <dd>
              <span data-workdesk-skills-pill="" data-workdesk-skills-readonly="">
                {scopeLabel(rule.scope)}
              </span>
            </dd>
            <dt>{deskText("谁能用", "Who can use it")}</dt>
            <dd>
              {entry.agents.map((agent) => (
                <span key={agent} data-workdesk-skills-pill="" data-small="">
                  {agent}
                </span>
              ))}
            </dd>
            <dt>{deskText("调用名", "Command")}</dt>
            <dd>
              <code data-workdesk-skills-code="">{skillInvocation(entry.name)}</code>
              <button
                type="button"
                data-workdesk-skill-copy=""
                data-workdesk-skills-pill=""
                data-action=""
                onClick={() => void copy(entry)}
              >
                <CopyIcon aria-hidden strokeWidth={2} />
                {deskText("复制", "Copy")}
              </button>
              <button
                type="button"
                data-workdesk-skills-pill=""
                data-action=""
                disabled={!environmentId}
                onClick={() => void reveal(entry)}
              >
                <FolderOpenIcon aria-hidden strokeWidth={2} />{deskText("在 Finder 中显示", "Show in Finder")}
              </button>
            </dd>
          </dl>
          <p data-workdesk-skills-readonly-note="">{deskText("开关和范围即将可以调整", "Availability and scope controls are coming soon.")}</p>
        </WorkbenchDisclosure>
      </li>
    );
  };

  return (
    <div data-workdesk-skills-page="" className="flex min-h-0 flex-1 flex-col">
      <div data-workdesk-skills-bar="">
        <div role="tablist" data-workdesk-skills-tablist="">
          {(
            [
              ["skills", deskText("技能", "Skills"), String(entries.length)],
              ["tools", deskText("工具连接", "Tool connections"), ""],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-workdesk-skills-tab={id}
              onClick={() => setTab(id)}
            >
              {label}
              {count ? <span>{count}</span> : null}
            </button>
          ))}
        </div>
        {tab === "skills" ? (
          <div data-workdesk-skills-searchbox="">
            <SearchIcon aria-hidden strokeWidth={2} />
            <input
              ref={searchRef}
              // A bare input takes a card fill and a shadow on focus from the Apple theme; this
              // slot is what that rule leaves alone (it was the square patch inside the capsule).
              data-slot="input"
              data-workdesk-skills-search=""
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveName(null);
              }}
              onKeyDown={onSearchKeyDown}
              placeholder={deskText("搜索技能", "Search skills")}
              aria-label={deskText("搜索技能", "Search skills")}
              autoComplete="off"
              spellCheck={false}
            />
            {query ? null : <span data-workdesk-skills-kbd="">
              {formatShortcutLabel({ key: "f", modKey: true, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })}
            </span>}
            {query ? (
              <button
                type="button"
                data-workdesk-skills-clear=""
                aria-label={deskText("清除搜索", "Clear search")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={clearQuery}
              >
                <XIcon aria-hidden strokeWidth={2.5} />
              </button>
            ) : null}
            <button
              type="button"
              aria-pressed={onlyStars}
              data-skill-favorites=""
              onClick={() => {
                setOnlyStars(!onlyStars);
                setActiveName(null);
                setOpenName(null);
                scrollRef.current?.scrollTo(0, 0);
              }}
            >
              <Star size={14} aria-hidden fill={onlyStars ? "currentColor" : "none"} />
              {uiText("Starred skills")}
            </button>
          </div>
        ) : null}
      </div>

      {tab === "tools" ? (
        <ToolConnections environmentId={environmentId} />
      ) : (
        <div ref={scrollRef} data-workdesk-skills-scroll="">
          <div data-workdesk-skills-meta="" hidden={!searching}>
            {searching ? (
              <>
                <span>
                  {deskText("「","“")}{query.trim()}{deskText("」","”")} · <b>{results.length}</b> {deskText("项", " matches")}
                </span>
                {results.length > 0 ? (
                  <>
                    <span>{deskText("匹配名称、调用名、分类、描述", "Search names, commands, categories and descriptions")}</span>
                    <span data-workdesk-skills-hints="">
                      <span data-workdesk-skills-kbd="">↑↓</span>{deskText("选择", "Select")}
                      <span data-workdesk-skills-kbd="">⏎</span>{deskText("打开", "Open")}
                      <span data-workdesk-skills-kbd="">esc</span>{deskText("清除", "Clear")}
                    </span>
                  </>
                ) : (
                  <span data-workdesk-skills-hints="">
                    <span data-workdesk-skills-kbd="">esc</span>{deskText("清除", "Clear")}
                  </span>
                )}
              </>
            ) : (
              <span>
                {entries.length} {deskText("个技能 ·", " skills · ")} {enabledCount} {deskText("个已开启", " enabled")}
              </span>
            )}
          </div>

          {searching && results.length === 0 ? (
            <p data-workdesk-skills-empty="">
              {deskText("没有匹配「", "No skills match “")}{query.trim()}{deskText("」的技能。", "”.")}
              {suggestion ? (
                <button
                  type="button"
                  data-workdesk-skills-pill=""
                  data-workdesk-skills-suggest=""
                  onClick={() => setQuery(suggestion.query)}
                >
                  {deskText("改搜「", "Search for “")}{suggestion.query}{deskText("」· ", "” · ")}{suggestion.count} {deskText("项", " matches")}
                  <span data-workdesk-skills-kbd="">⏎</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-workdesk-skills-pill=""
                  data-workdesk-skills-suggest=""
                  onClick={clearQuery}
                >
                  {deskText("清除搜索 · 看全部", "Clear search · Show all ")} {entries.length} {deskText("项", " entries")}
                </button>
              )}
            </p>
          ) : searching ? (
            <ul data-workdesk-skills-list="">{results.map(renderRow)}</ul>
          ) : entries.length === 0 ? (
            <p data-workdesk-skills-empty="">
              {onlyStars ? uiText("Star a skill to see it here") : uiText("No skills yet")}
            </p>
          ) : (
            <div data-skills-grid="">
              {groups.map((group) => (
                <section key={group.id} data-workdesk-skills-section={group.id}>
                  <h3 data-workdesk-skills-group="">
                    {group.label}
                    <span>{group.items.length}</span>
                  </h3>
                  <ul data-workdesk-skills-list="">{group.items.map(renderRow)}</ul>
                </section>
              ))}
            </div>
          )}
          {help}
        </div>
      )}
    </div>
  );
}

const AGENT_LABEL: Record<McpServerSummary["agent"], string> = {
  get stardust() { return deskText("Muteki 自带", "Built into Muteki"); },
  claude: "Claude",
  codex: "Codex",
};

function ToolConnections({ environmentId }: { readonly environmentId: EnvironmentId | null }) {
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "error" } | { kind: "ready"; servers: McpServerSummary[] }
  >({ kind: "loading" });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the configured MCP list once per open tab and aborts on close
  useEffect(() => {
    if (!environmentId) return;
    const controller = new AbortController();
    loadMcpServers(environmentId, controller.signal)
      .then((servers) => setState({ kind: "ready", servers }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: "error" });
      });
    return () => controller.abort();
  }, [environmentId]);
  if (state.kind !== "ready")
    return (
      <div data-workdesk-skills-scroll="">
        <p data-workdesk-skills-empty="">
          {state.kind === "error" ? deskText("读不到工具连接，稍后再试", "Could not load tool connections. Try again later.") : deskText("正在读取工具连接…", "Loading tool connections…")}
        </p>
      </div>
    );
  return (
    <div data-workdesk-skills-scroll="" data-workdesk-tools="">
      <div data-workdesk-skills-meta="">
        <span>{deskText("各个模型配置好的工具连接（MCP）。要增删，改对应模型的配置文件。", "Tool connections (MCP) for each model. Edit the model’s configuration file to add or remove connections.")}</span>
      </div>
      <ul data-workdesk-skills-list="">
        {state.servers.map((server) => (
          <li key={`${server.agent}:${server.name}`} data-workdesk-mcp={server.name}>
            <div data-workdesk-skills-row="" data-off={server.enabled ? undefined : ""}>
              <div data-workdesk-skills-main="">
                <span data-workdesk-skills-icon="" aria-hidden>
                  {server.transport === "http" ? (
                    <GlobeIcon strokeWidth={1.75} />
                  ) : (
                    <PlugIcon strokeWidth={1.75} />
                  )}
                </span>
                <span data-workdesk-skills-text="">
                  <span data-workdesk-skills-name="">
                    <span>{server.agent === "stardust" ? deskText("Muteki", "Muteki") : server.name}</span>
                  </span>
                  <span data-workdesk-skills-desc="">
                    {server.transport === "http" ? deskText("在线服务", "Online service") : deskText("本机程序", "Local program")}
                    {server.target ? ` · ${server.target}` : ""}
                  </span>
                </span>
                <span data-workdesk-skills-summary="">
                  {server.enabled ? deskText("已启用", "Enabled") : deskText("已停用", "Disabled")} · {AGENT_LABEL[server.agent]}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
