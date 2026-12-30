import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useOrgSnapshot } from "../../state/organization";
import { useOrcaBotStore } from "../orcaSidebar/orcaBotStore";
import { OrgOverview } from "../organization/OrgOverview";
import { useDeskInbox, useOpenInboxEntry, useOpenWorkThread } from "./useWorkdesk";
import type { JudgmentEntry } from "./workdeskLogic";

/**
 * 今日简报, a page in the main column with 「‹ 返回」 (OrcaCommandOverlay). Its 「N 件事需要你」
 * is the sidebar's 等你判断, from the same queue, and it lists the queue's thread-side entries
 * (验收 / 卡住 / 继续？) next to the decisions.
 */
export function WorkdeskBriefing() {
  const { snapshot } = useOrgSnapshot();
  const nowMinute = useNowMinute();
  const nowMs = Date.parse(`${nowMinute}:00Z`);
  const openThread = useOpenWorkThread();
  const { actions: queue } = useDeskInbox();
  const open = useOpenInboxEntry();
  const visible = new Set(queue.map((entry) => entry.signal?.decision?.id));
  const decisionIds = new Set(
    snapshot.decisions
      .filter((decision) => decision.status === "open")
      .map((decision) => decision.id),
  );
  const others = queue.filter(
    (entry: JudgmentEntry<EnvironmentThreadShell>) =>
      !(entry.signal?.decision && decisionIds.has(entry.signal.decision.id)),
  );
  return (
    <div data-workdesk-briefing="" className="flex min-h-0 flex-1 flex-col pt-1">
      <OrgOverview
        snapshot={{
          ...snapshot,
          decisions: snapshot.decisions.filter((d) => d.status !== "open" || visible.has(d.id)),
        }}
        nowMs={nowMs}
        needYou={queue.length}
        judgment={others.map((entry) => ({
          id: entry.id,
          onOpen: () => open(entry),
          tag: entry.tag,
          title: entry.title,
          threadId: entry.row?.thread.id ?? entry.signal?.threadId ?? null,
          environmentId: entry.row?.thread.environmentId ?? null,
        }))}
        onOpenThread={(threadId, environmentId) => openThread(threadId, environmentId ?? null)}
        onOpenAllWork={() => {
          useOrcaBotStore.getState().setRailTab("tasks");
          useOrcaBotStore.getState().setActivePanel({ kind: "tasks" });
        }}
      />
    </div>
  );
}
