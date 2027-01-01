import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  DEFAULT_AUTO_SHELF_HOURS,
  type AutoShelfHoursOption,
  type BotAccent,
  type OrcaBot,
} from "./orcaBotLogic";

export type OrcaRailTab = "overview" | "org" | "tasks" | "projects" | "duties";

export type OrcaCommandPanel =
  | null
  | {
      readonly kind: "chief";
      readonly botId?: string;
      readonly itemId?: string;
      readonly decisionId?: string;
      readonly all?: boolean;
    }
  | { readonly kind: "overview" }
  | { readonly kind: "inbox" }
  | { readonly kind: "tasks" }
  | { readonly kind: "automations"; readonly taskId?: string }
  | { readonly kind: "skills" }
  | { readonly kind: "team"; readonly create?: boolean }
  | { readonly kind: "bot"; readonly botId: string };

export interface NewBotInput {
  readonly name: string;
  readonly avatar: string;
  readonly accent: BotAccent;
  readonly role: string;
  readonly soul: string;
  readonly memory: string;
  readonly projectKeys: readonly string[];
  readonly keywords: readonly string[];
}

export const CHIEF_BOT_ID = "bot-chief";

const DEFAULT_BOTS: readonly OrcaBot[] = [
  {
    id: CHIEF_BOT_ID,
    name: "Muteki",
    avatar: "M",
    accent: "violet",
    isChief: true,
    primaryThreadKey: null,
    role: "帮你拆分任务、跟进进度，需要你决定时提醒你",
    soul: "先弄清交付目标，按需要分工，交付前核实结果。外发或删除前请用户确认。",
    memory: "优先汇报需要用户决策的事项。",
    projectKeys: [],
    keywords: [],
    threadKeys: [],
    excludedThreadKeys: [],
    collapsed: false,
    createdAt: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "bot-release",
    name: "检查助手",
    avatar: "查",
    accent: "blue",
    primaryThreadKey: null,
    role: "帮你核对文件、清单和交付结果",
    soul: "按用户给定的标准检查，指出问题及位置，改动原件前请用户确认。",
    memory: "记录检查标准和待解决的问题。",
    projectKeys: [],
    keywords: [],
    threadKeys: [],
    excludedThreadKeys: [],
    collapsed: false,
    createdAt: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "bot-media",
    name: "写作助手",
    avatar: "写",
    accent: "amber",
    primaryThreadKey: null,
    role: "帮你起草、整理和修改文字",
    soul: "根据读者和用途写草稿，保留作者原意，发送或发布前请用户确认。",
    memory: "记录读者、用途和截止时间。",
    projectKeys: [],
    keywords: [],
    threadKeys: [],
    excludedThreadKeys: [],
    collapsed: true,
    createdAt: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "bot-radar",
    name: "信息助手",
    avatar: "信",
    accent: "emerald",
    primaryThreadKey: null,
    role: "帮你查资料、核实出处和整理变化",
    soul: "优先核对一手来源，注明时间和出处，把已核实的事实和推测分开。",
    memory: "记录查过的来源和时间。",
    projectKeys: [],
    keywords: [],
    threadKeys: [],
    excludedThreadKeys: [],
    collapsed: true,
    createdAt: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "bot-exec",
    name: "执行助手",
    avatar: "执",
    accent: "blue",
    primaryThreadKey: null,
    role: "帮你改代码、写脚本、修 bug、跑测试和打包部署",
    soul: "先看清现有代码与上下文，改动克制精准，改完自己跑测试或编译核验，只回报实测结果。推送远端、上线或删除前先请用户确认。",
    memory: "记录项目目录、常用构建命令、环境路径和已知坑点。",
    projectKeys: [],
    keywords: [],
    threadKeys: [],
    excludedThreadKeys: [],
    collapsed: true,
    createdAt: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "bot-compute",
    name: "科研计算助手",
    avatar: "算",
    accent: "violet",
    primaryThreadKey: null,
    role: "帮你做光学仿真、数学推导、数据脚本与指标出图校验",
    soul: "物理单位、坐标系和数值口径必须写明，复现实验时保留配置与随机种子，区分仿真结果与实验实测，绝不拿估算冒充实算。",
    memory: "记录常用物理参数、仿真环境、ROI 定义和历史基线指标。",
    projectKeys: [],
    keywords: [],
    threadKeys: [],
    excludedThreadKeys: [],
    collapsed: true,
    createdAt: "2026-11-29T00:00:00.000Z",
  },
  {
    id: "bot-design",
    name: "设计助手",
    avatar: "设",
    accent: "rose",
    primaryThreadKey: null,
    role: "帮你打磨前端界面、PPT 与图文排版、配色动效与视觉提示词",
    soul: "先立清视觉主线和层级留白，注重配色统一、信息密度克制和交互顺手度，交付前看实图检查对齐与细节。",
    memory: "记录偏好画风、配色习惯、排版比例和角色设定。",
    projectKeys: [],
    keywords: [],
    threadKeys: [],
    excludedThreadKeys: [],
    collapsed: true,
    createdAt: "2026-11-29T00:00:00.000Z",
  },
];

interface OrcaBotStoreState {
  bots: OrcaBot[];
  railTab: OrcaRailTab;
  selectedBotId: string;
  activePanel: OrcaCommandPanel;
  autoShelfHours: AutoShelfHoursOption;
  expandedProjectKeys: Record<string, boolean>;
  setRailTab: (tab: OrcaRailTab) => void;
  setSelectedBotId: (botId: string) => void;
  setActivePanel: (panel: OrcaCommandPanel) => void;
  setAutoShelfHours: (hours: AutoShelfHoursOption) => void;
  toggleBotCollapsed: (botId: string) => void;
  toggleProjectExpanded: (projectKey: string) => void;
  createBot: (input: NewBotInput) => OrcaBot;
  updateBot: (botId: string, patch: Partial<Omit<OrcaBot, "id" | "createdAt">>) => void;
  setBotPrimaryThread: (botId: string, threadKey: string | null) => void;
  deleteBot: (botId: string) => void;
  assignThreadToBot: (botId: string, threadKey: string) => void;
  unassignThreadFromBot: (botId: string, threadKey: string) => void;
  resetDefaultBots: () => void;
}

/** Older builds stored 管家 / 定时; they are 组织 / 职责 now, and the overview leads. */
export function migrateRailTab(stored: string | undefined): OrcaRailTab {
  switch (stored) {
    case "org":
    case "bots":
      return "org";
    case "tasks":
    case "projects":
      return stored;
    case "duties":
    case "automations":
      return "duties";
    default:
      return "overview";
  }
}

function makeBotId(): string {
  return `bot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function ensureChiefBot(bots: OrcaBot[]): OrcaBot[] {
  const hasChief = bots.some((bot) => bot.isChief || bot.id === CHIEF_BOT_ID);
  if (hasChief) {
    return bots.map((bot) => (bot.id === CHIEF_BOT_ID ? { ...bot, isChief: true } : bot));
  }
  const chief = DEFAULT_BOTS[0];
  return chief ? [chief, ...bots] : bots;
}

export const useOrcaBotStore = create<OrcaBotStoreState>()(
  persist(
    (set) => ({
      bots: [...DEFAULT_BOTS],
      railTab: "overview",
      selectedBotId: CHIEF_BOT_ID,
      // The app opens on the last work item; overlay pages open only on request.
      activePanel: null,
      autoShelfHours: DEFAULT_AUTO_SHELF_HOURS,
      expandedProjectKeys: {},
      setRailTab: (railTab) => set({ railTab }),
      setSelectedBotId: (selectedBotId) => set({ selectedBotId }),
      setActivePanel: (activePanel) => set({ activePanel }),
      setAutoShelfHours: (autoShelfHours) => set({ autoShelfHours }),
      toggleBotCollapsed: (botId) =>
        set((state) => ({
          bots: state.bots.map((bot) =>
            bot.id === botId ? { ...bot, collapsed: !bot.collapsed } : bot,
          ),
        })),
      toggleProjectExpanded: (projectKey) =>
        set((state) => ({
          expandedProjectKeys: {
            ...state.expandedProjectKeys,
            [projectKey]: !state.expandedProjectKeys[projectKey],
          },
        })),
      createBot: (input) => {
        const created: OrcaBot = {
          id: makeBotId(),
          name: input.name.trim() || "未命名 BOT",
          avatar: input.avatar.trim().slice(0, 2) || "B",
          accent: input.accent,
          primaryThreadKey: null,
          role: input.role.trim(),
          soul: input.soul.trim(),
          memory: input.memory.trim(),
          projectKeys: [...input.projectKeys],
          keywords: input.keywords.map((k) => k.trim()).filter(Boolean),
          threadKeys: [],
          excludedThreadKeys: [],
          collapsed: false,
          createdAt: new Date().toISOString(),
        };
        set((state) => ({
          bots: [...state.bots, created],
          railTab: "org",
          selectedBotId: created.id,
          activePanel: { kind: "bot", botId: created.id },
        }));
        return created;
      },
      updateBot: (botId, patch) =>
        set((state) => ({
          bots: state.bots.map((bot) => (bot.id === botId ? { ...bot, ...patch } : bot)),
        })),
      setBotPrimaryThread: (botId, primaryThreadKey) =>
        set((state) => ({
          bots: state.bots.map((bot) => (bot.id === botId ? { ...bot, primaryThreadKey } : bot)),
        })),
      deleteBot: (botId) =>
        set((state) => {
          if (botId === CHIEF_BOT_ID) return state;
          return {
            bots: state.bots.filter((bot) => bot.id !== botId),
            selectedBotId: state.selectedBotId === botId ? CHIEF_BOT_ID : state.selectedBotId,
            activePanel:
              state.activePanel?.kind === "bot" && state.activePanel.botId === botId
                ? null
                : state.activePanel,
          };
        }),
      assignThreadToBot: (botId, threadKey) =>
        set((state) => ({
          bots: state.bots.map((bot) => {
            if (bot.isChief) return bot;
            if (bot.id !== botId) {
              // Ensure unique explicit assignment across specialist bots.
              return {
                ...bot,
                threadKeys: bot.threadKeys.filter((k) => k !== threadKey),
              };
            }
            const threadKeys = bot.threadKeys.includes(threadKey)
              ? bot.threadKeys
              : [threadKey, ...bot.threadKeys];
            const excludedThreadKeys = bot.excludedThreadKeys.filter((k) => k !== threadKey);
            return { ...bot, threadKeys, excludedThreadKeys };
          }),
        })),
      unassignThreadFromBot: (botId, threadKey) =>
        set((state) => ({
          bots: state.bots.map((bot) => {
            if (bot.id !== botId) return bot;
            const threadKeys = bot.threadKeys.filter((k) => k !== threadKey);
            const excludedThreadKeys = bot.excludedThreadKeys.includes(threadKey)
              ? bot.excludedThreadKeys
              : [...bot.excludedThreadKeys, threadKey];
            return { ...bot, threadKeys, excludedThreadKeys };
          }),
        })),
      resetDefaultBots: () =>
        set({
          bots: [...DEFAULT_BOTS],
          railTab: "overview",
          selectedBotId: CHIEF_BOT_ID,
          autoShelfHours: DEFAULT_AUTO_SHELF_HOURS,
        }),
    }),
    {
      name: "stardust:orca-bots:v2",
      partialize: ({ bots, railTab, selectedBotId, autoShelfHours, expandedProjectKeys }) => ({
        bots,
        railTab,
        selectedBotId,
        autoShelfHours,
        expandedProjectKeys,
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<OrcaBotStoreState> | undefined;
        return {
          ...currentState,
          ...persisted,
          bots: ensureChiefBot(persisted?.bots ?? currentState.bots),
          railTab: migrateRailTab(persisted?.railTab as string | undefined),
          autoShelfHours: persisted?.autoShelfHours ?? currentState.autoShelfHours,
        };
      },
    },
  ),
);

/** True for the chief butler's own console thread, which never auto-routes its model. */
export function isChiefConsoleThread(threadKey: string): boolean {
  return useOrcaBotStore
    .getState()
    .bots.some((bot) => bot.isChief === true && bot.primaryThreadKey === threadKey);
}
