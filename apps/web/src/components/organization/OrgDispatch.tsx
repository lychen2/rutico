import { useWorkdeskCopy } from "../workdesk/useWorkdeskCopy";
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, ModelSelection, OrgBot, ProviderInstanceId } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { XIcon } from "~/components/stardust-icons";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor, type ProviderInstanceEntry } from "../../providerInstances";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../../state/server";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { botShortName, prettyModelSlug } from "./orgLogic";

/** "Claude Opus 5.5" → "Opus 5.5": the chip has room for the model, not the vendor. */
export function shortModelLabel(
  selection: Pick<ModelSelection, "instanceId" | "model"> | null,
  entries: ReadonlyArray<ProviderInstanceEntry>,
): string | null {
  if (!selection) return null;
  const entry = entries.find((candidate) => candidate.instanceId === selection.instanceId);
  const name = entry?.models.find((model) => model.slug === selection.model)?.name;
  return name ? name.replace(/^Claude[ -]+/i, "") : prettyModelSlug(selection.model);
}

function useProviderEntries(environmentId: EnvironmentId | null) {
  const settings = useEnvironmentSettings(environmentId ?? ("" as EnvironmentId));
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId ?? ("" as EnvironmentId))) ??
    EMPTY_SERVER_PROVIDERS;
  return {
    settings,
    providers,
    entries: environmentId ? providerInstanceEntriesFor(providers, settings, null) : [],
  };
}

/**
 * The model chip of a dispatch box: shows 「自动 · 总管家决定」 or the Bot's model with a
 * 「Bot 设定」 badge, and opens the regular model picker to pick one for this dispatch.
 */
export function OrgModelChip({
  bot,
  value,
  onChange,
  chiefDecides = false,
  compact = false,
}: {
  readonly bot: OrgBot;
  readonly value: ModelSelection | null;
  readonly onChange: (value: ModelSelection | null) => void;
  /** The overview's box: the chief picks a model per task, so the default reads 「自动」. */
  readonly chiefDecides?: boolean;
  readonly compact?: boolean;
}) {
  const { choose, name: displayName } = useWorkdeskCopy();
  const environmentId = usePrimaryEnvironmentId();
  const { settings, providers, entries } = useProviderEntries(environmentId);
  const botModel = chiefDecides ? null : bot.modelSelection;
  const shown = value ?? botModel;
  const fallbackInstance = entries[0]?.instanceId ?? ("" as ProviderInstanceId);
  const label = value
    ? (shortModelLabel(value, entries) ?? choose("模型", "Model"))
    : botModel
      ? (shortModelLabel(botModel, entries) ?? choose("模型", "Model"))
      : choose("自动", "Auto");
  const badge = value ? choose("本次", "This time") : botModel ? choose("Bot 设定", "Assistant default") : choose(`${botShortName(bot)}决定`, bot.id ? `${displayName(bot)} decides` : "Assistant decides");
  return (
    <span className="inline-flex items-center gap-0.5" data-org-model-chip="">
      <ProviderModelPicker
        environmentId={environmentId}
        activeInstanceId={shown?.instanceId ?? fallbackInstance}
        model={shown?.model ?? ""}
        lockedProvider={null}
        instanceEntries={entries}
        modelOptionsByInstance={getCustomModelOptionsByInstance(
          settings,
          providers,
          shown?.instanceId ?? null,
          shown?.model ?? null,
        )}
        isComposerOwned={false}
        {...(compact && shown ? {} : { triggerLabel: label })}
        triggerAriaLabel={`${choose("模型：", "Model: ")}${label} · ${badge}`}
        triggerSuffix={
          !compact && (
            <span
              data-org-model-badge=""
              className="ml-0.5 rounded-[5px] bg-[color-mix(in_srgb,var(--stardust-accent,#6d5ce8)_16%,transparent)] px-1.5 text-[10px] leading-4 font-medium text-[var(--stardust-accent,#6d5ce8)]"
            >
              {badge}
            </span>
          )
        }
        triggerClassName={
          compact
            ? "h-7 rounded-lg bg-muted/70 px-2 text-xs font-medium hover:bg-accent"
            : "h-8 rounded-full bg-muted/70 px-2.5 text-xs font-semibold hover:bg-accent"
        }
        onInstanceModelChange={(instanceId, model) =>
          onChange(createModelSelection(instanceId, model))
        }
      />
      {value ? (
        <button
          type="button"
          aria-label={choose("恢复默认模型", "Reset to default model")}
          onClick={() => onChange(null)}
          className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <XIcon className="size-3" />
        </button>
      ) : null}
    </span>
  );
}
