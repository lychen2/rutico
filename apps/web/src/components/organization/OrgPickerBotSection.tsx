import type { ModelSelection, OrgBot } from "@t3tools/contracts";
import { useState } from "react";

import { useOrgCommands } from "../../state/organization";
import { toastManager } from "../ui/toast";
import { botShortName } from "./orgLogic";
import { OrgButton } from "./OrgUi";

export function sameModel(
  a: Pick<ModelSelection, "instanceId" | "model"> | null,
  b: Pick<ModelSelection, "instanceId" | "model"> | null,
): boolean {
  return a !== null && b !== null && a.instanceId === b.instanceId && a.model === b.model;
}

/**
 * In a Bot thread the picker asks what a model change means: this thread only (the default),
 * or the Bot's own default for future work.
 */
export function OrgPickerBotSection({
  bot,
  selection,
}: {
  readonly bot: OrgBot;
  readonly selection: ModelSelection | null;
}) {
  const commands = useOrgCommands();
  const [saved, setSaved] = useState(false);
  const isDefault = sameModel(selection, bot.modelSelection);
  const short = botShortName(bot);
  return (
    <section
      aria-label="Bot 模型设定"
      data-org-picker-bot=""
      className="mx-2 my-2 rounded-lg border border-border/70 bg-muted/35 px-3 py-2"
      onMouseDown={(event) => event.stopPropagation()}
    >
      <p className="text-xs text-foreground/85">
        这是「{bot.name}」的会话：改动只对本会话生效
      </p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <OrgButton tone="soft" className="h-6 px-2 text-[11.5px]" aria-pressed={!isDefault}>
          只改本会话
        </OrgButton>
        <OrgButton
          tone="soft"
          className="h-6 px-2 text-[11.5px] text-[var(--stardust-accent,#6d5ce8)]"
          disabled={selection === null || isDefault || saved}
          onClick={() => {
            if (!selection) return;
            void commands
              .upsertBot({ ...bot, modelSelection: selection, updatedAt: new Date().toISOString() })
              .then((result) => {
                if (result.ok) {
                  setSaved(true);
                  toastManager.add({ type: "success", title: `已设为${short}默认模型` });
                } else {
                  toastManager.add({
                    type: "error",
                    title: "没有保存",
                    description: result.message,
                  });
                }
              });
          }}
        >
          {isDefault || saved ? `已是${short}默认` : `设为${short}默认`}
        </OrgButton>
      </div>
    </section>
  );
}
