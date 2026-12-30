import type { OrgBot, OrgSnapshot, OrgWorkItem } from "@t3tools/contracts";
import { uiText } from "../../i18n";
import { useProjects } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useOrcaBotStore } from "../orcaSidebar/orcaBotStore";
import { botReceipts, taskPhase, taskTitle } from "./chiefDeskLogic";
import { useChiefJudgedItemIds } from "./WorkdeskChiefJudgments";

export function ChiefReceipts({
  snapshot,
  threadId,
  bot,
  questionThreadKey,
}: {
  snapshot: OrgSnapshot;
  threadId: string;
  bot: OrgBot;
  questionThreadKey: string | null;
}) {
  const open = useOrcaBotStore((s) => s.setActivePanel);
  const primary = usePrimaryEnvironmentId();
  const projects = useProjects();
  const judged = useChiefJudgedItemIds(questionThreadKey);
  const rows = botReceipts(snapshot, bot, threadId).filter(
    (row) =>
      // A task with a result card in this conversation is already listed by its card.
      !(row.resultVersion !== undefined && row.originThreadId === threadId) &&
      (!bot.isChief || (!judged.has(row.id) && !(questionThreadKey && row.threadId === threadId))),
  );
  if (!rows.length) return null;
  const names = new Map<string, string>(
    projects.filter((p) => p.environmentId === primary).map((p) => [p.id, p.title]),
  );
  function label(row: OrgWorkItem) {
    const name = names.get(row.projectId);
    const title = taskTitle(row);
    return name && !title.includes(name) ? name + " · " + title : title;
  }
  const entry = (r: OrgWorkItem) => (
    <button
      type="button"
      key={r.id}
      data-bot-task={r.id}
      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted"
      onClick={() => open({ kind: "chief", botId: bot.id, itemId: r.id })}
    >
      <span className="min-w-0 flex-1 truncate">
        {label(r)}
        {(r.progress || r.resultSummary || r.reviewSummary) && (
          <small className="block truncate text-muted-foreground">
            {r.status === "done"
              ? (r.resultSummary ?? r.reviewSummary)
              : r.progress
                ? `${r.progress.done}/${r.progress.total}`
                : r.reviewSummary || r.resultSummary}
          </small>
        )}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{taskPhase(r)}</span>
    </button>
  );
  return (
    <div className="chat-content-lane py-2" data-chief-receipts="">
      <div className="rounded-xl border border-border/60 px-2 py-1 text-stardust-body">
        <div data-chief-latest="">{entry(rows[0]!)}</div>
        {rows.length > 1 && (
          <details>
            <summary className="cursor-pointer px-2 py-1 text-xs text-muted-foreground">
              {uiText("All tasks")} · {rows.length}
            </summary>
            <div className="max-h-52 overflow-auto">{rows.slice(1).map(entry)}</div>
          </details>
        )}
      </div>
    </div>
  );
}
