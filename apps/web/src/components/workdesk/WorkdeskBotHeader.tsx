import { isAssistantTask } from "./assistantUse";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useWorkdeskStore } from "./workdeskStore";
import { useWorkdeskCopy } from "./useWorkdeskCopy";
import type { OrgBot } from "@t3tools/contracts";
import { useState } from "react";

import { isWorking } from "./workdeskLogic";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useOrgCommands } from "../../state/organization";
import { OrcaBotEditorDialog } from "../orcaSidebar/OrcaBotEditorDialog";
import { useOrcaBotStore } from "../orcaSidebar/orcaBotStore";
import { prettyModelSlug } from "../organization/orgLogic";
import { LiveAssistantAvatar } from "./AssistantAvatar";
import { toastManager } from "../ui/toast";
import { legacyBotOf } from "./useWorkdesk";

/**
 * The top bar over a Bot's own conversation: 「(星) 星尘总管家 Opus 5.5 · 设定」.
 * 设定 opens the Bot's existing settings dialog.
 */
export function WorkdeskBotHeader({
  bot,
  model,
  desk = false,
}: {
  readonly desk?: boolean;
  readonly bot: OrgBot;
  /** Current conversation model. Only fall back to the assistant preset when absent. */
  readonly model: string | null;
}) {
  const { text: uiText, choose: deskText, name: assistantDisplayName } = useWorkdeskCopy();
  const [editing, setEditing] = useState(false);
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const environmentId = usePrimaryEnvironmentId();
  const commands = useOrgCommands();
  const localBots = useOrcaBotStore((state) => state.bots);
  const updateLocalBot = useOrcaBotStore((state) => state.updateBot);
  const deleteLocalBot = useOrcaBotStore((state) => state.deleteBot);
  const slug = desk ? null : (model ?? bot.modelSelection?.model ?? null);
  return (
    <div
      data-workdesk-bot-header={bot.id}
      className="flex min-w-0 flex-1 items-center gap-2 [-webkit-app-region:no-drag]"
    >
      <LiveAssistantAvatar bot={bot} size={24} />
      <span className="min-w-0 max-w-[55%] shrink-0 truncate text-sm font-semibold text-foreground">{assistantDisplayName(bot)}</span>
      <span className="flex min-w-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
        {!desk ? (
          <button
            data-workdesk-open-tasks=""
            type="button"
            className="cursor-pointer hover:text-foreground"
            onClick={() =>
              useOrcaBotStore.getState().setActivePanel({ kind: "chief", botId: bot.id })
            }
          >
            {uiText("Tasks")}
          </button>
        ) : null}
        {slug ? <span className="truncate" data-workdesk-bot-model="">{prettyModelSlug(slug)}</span> : null}
        {slug ? <span aria-hidden>·</span> : null}
        <button
          type="button"
          data-workdesk-bot-settings=""
          onClick={() => setEditing(true)}
          className="cursor-pointer hover:underline"
          style={{ color: "var(--stardust-accent,#6d5ce8)" }}
        >
          {uiText("Configure assistant")}
        </button>
      </span>
      {editing ? (
        <OrcaBotEditorDialog
          key={bot.id}
          open
          onOpenChange={(open) => {
            if (!open) setEditing(false);
          }}
          initialBot={legacyBotOf(bot, localBots)}
          projects={projects}
          orgBot={bot}
          onSubmit={(input) => updateLocalBot(bot.id, input)}
          onSubmitOrg={(patch) => {
            void commands
              .upsertBot({ ...bot, ...patch, updatedAt: new Date().toISOString() })
              .then((result) => {
                if (!result.ok) {
                  toastManager.add({
                    type: "error",
                    title: uiText("Could not save assistant settings to the server"),
                    description: result.message,
                  });
                }
              });
          }}
          onDelete={
            bot.isChief
              ? undefined
              : async () => {
                  const local = localBots.find((b) => b.id === bot.id);
                  const refs = [
                    useWorkdeskStore.getState().botThreads[bot.id],
                    ...[local?.primaryThreadKey, ...(local?.threadKeys ?? [])].map((k) =>
                      k ? parseScopedThreadKey(k) : null,
                    ),
                  ].filter((ref) => !ref || !threads.some(
                    (thread) => thread.id === ref.threadId && thread.environmentId === ref.environmentId && isAssistantTask(thread),
                  ));
                  if (refs.some((r) => r && r.environmentId !== environmentId)) {
                    toastManager.add({ type: "error", title: deskText("请先核实其他环境中的助手会话。", "Check this assistant’s conversations in other environments first.") });
                    return;
                  }
                  if (
                    threads.some(
                      (t) =>
                        refs.some(
                          (r) => r?.threadId === t.id && r.environmentId === t.environmentId,
                        ) && isWorking(t),
                    )
                  ) {
                    toastManager.add({
                      type: "error",
                      title: deskText("助手还有正在运行的会话", "This assistant is still working"),
                      description: deskText("请等它结束或先停止，再删除助手。", "Wait for the conversation to finish or stop it before deleting the assistant."),
                    });
                    return;
                  }
                  const result = await commands.deleteBot(
                    bot.id,
                    refs.flatMap((r) => (r ? [r.threadId] : [])),
                  );
                  if (!result.ok) {
                    toastManager.add({
                      type: "error",
                      title: deskText("暂不能删除助手", "Cannot delete this assistant yet"),
                      description: deskText("请先检查是否还有运行中或待回答的任务，再确认服务连接。", "Check for running tasks or unanswered questions, then check your connection."),
                    });
                    return;
                  }
                  deleteLocalBot(bot.id);
                  useWorkdeskStore.setState((state) => {
                    const botThreads = { ...state.botThreads };
                    delete botThreads[bot.id];
                    return {
                      botThreads,
                      teamBotId: state.teamBotId === bot.id ? null : state.teamBotId,
                    };
                  });
                  useOrcaBotStore.getState().setActivePanel(null);
                }
          }
        />
      ) : null}
    </div>
  );
}
