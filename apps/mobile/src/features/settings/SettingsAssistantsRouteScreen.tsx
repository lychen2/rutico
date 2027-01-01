import { useAtomValue } from "@effect/atom-react";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, ORG_WS_METHODS, type OrgBot } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { Menu } from "../../components/ui/Menu";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { connectionAtomRuntime } from "../../connection/runtime";
import { buildModelOptions } from "../../lib/modelOptions";
import { uuidv4 } from "../../lib/uuid";
import { useEnvironmentServerConfig } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { useSuppressAndroidHomeFab } from "../home/FabScrollContext";
import { useSettingsEnvironmentMenu } from "./components/SettingsEnvironmentFilterHeader";
import { SettingsRow } from "./components/SettingsRow";
import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";
import { useSettingsEnvironmentFilter, type SettingsTarget } from "./settings-environment-filter";

const snapshot = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "environment-data:org:snapshot-live",
  tag: ORG_WS_METHODS.subscribe,
});
const upsertBot = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:org:upsert-bot",
  tag: ORG_WS_METHODS.upsertBot,
});
const deleteBot = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:org:delete-bot",
  tag: ORG_WS_METHODS.deleteBot,
});

export function SettingsAssistantsRouteScreen() {
  const gt = useGT();
  const { selectedTargets, availableTargets } = useSettingsEnvironmentFilter();
  const environmentMenu = useSettingsEnvironmentMenu();
  const insets = useSafeAreaInsets();
  useSuppressAndroidHomeFab(true);
  return (
    <SettingsScreen title={gt`Assistants`} menus={[environmentMenu]}>
      <ScreenScrollView
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1"
        contentContainerClassName="gap-5 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        {selectedTargets.map((target) => (
          <EnvironmentAssistants key={target.environmentId} target={target} />
        ))}
        {!selectedTargets.length && (
          <Text className="text-foreground-muted">
            {availableTargets.length
              ? gt`No environments match these filters. Change the filter above.`
              : gt`Connect an environment to manage assistants.`}
          </Text>
        )}
      </ScreenScrollView>
    </SettingsScreen>
  );
}

function EnvironmentAssistants({ target }: { readonly target: SettingsTarget }) {
  const gt = useGT();
  const { environmentId } = target;
  const query = useEnvironmentQuery(snapshot({ environmentId, input: {} }));
  const writable = useAtomValue(upsertBot.permissionAtom(environmentId));
  const [draft, setDraft] = useState<OrgBot | null>(null);
  const add = () => {
    const now = new Date().toISOString();
    setDraft({
      id: `bot-${uuidv4()}`,
      name: "",
      avatar: "",
      accent: "blue",
      isChief: false,
      role: "",
      soul: "",
      memory: "",
      modelSelection: null,
      authority: "",
      dailyBudgetUsd: null,
      projectIds: [],
      createdAt: now,
      updatedAt: now,
    });
  };
  return (
    <SettingsSection
      title={target.label}
      footer={!writable && query.data ? gt`Read only` : undefined}
    >
      {query.error ? (
        <View className="gap-3 p-4">
          <Text>{query.error}</Text>
          <Button label={gt`Retry`} onPress={query.refresh} />
        </View>
      ) : !query.data ? (
        <Text className="p-4">{gt`Loading…`}</Text>
      ) : draft ? (
        <AssistantEditor
          key={draft.id}
          target={target}
          initial={draft}
          writable={writable}
          live={query.data.bots.find((bot) => bot.id === draft.id)}
          close={() => setDraft(null)}
        />
      ) : (
        <>
          {query.data.bots.map((bot) => (
            <SettingsRow
              key={bot.id}
              icon={bot.isChief ? "person.crop.circle" : "text.bubble"}
              label={bot.name}
              value={bot.role}
              valuePosition="below"
              onPress={() => setDraft(bot)}
            />
          ))}
          {writable && <SettingsRow icon="plus" label={gt`New assistant`} onPress={add} />}
        </>
      )}
    </SettingsSection>
  );
}

function AssistantEditor({
  target,
  initial,
  live,
  writable,
  close,
}: {
  readonly target: SettingsTarget;
  readonly initial: OrgBot;
  readonly live: OrgBot | undefined;
  readonly writable: boolean;
  readonly close: () => void;
}) {
  const gt = useGT();
  const { environmentId } = target;
  const [draft, setDraft] = useState(initial);
  const [budget, setBudget] = useState(initial.dailyBudgetUsd?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const upsert = useAtomCommand(upsertBot, { reportFailure: false });
  const remove = useAtomCommand(deleteBot, { reportFailure: false });
  const config = useEnvironmentServerConfig(environmentId);
  const models = buildModelOptions(config, initial.modelSelection, undefined, null);
  const selected = models.find(
    (model) =>
      model.selection.instanceId === draft.modelSelection?.instanceId &&
      model.selection.model === draft.modelSelection.model,
  );
  const amount = budget.trim() === "" ? null : Number(budget.replace(",", "."));
  const invalidBudget = amount !== null && (!Number.isFinite(amount) || amount < 0);
  const changed = initial.name !== "" && live?.updatedAt !== initial.updatedAt;
  const editable = writable && !saving && !changed;
  const submit = async (deleting: boolean) => {
    if (
      !editable ||
      submitting.current ||
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
    )
      return;
    submitting.current = true;
    setSaving(true);
    const name = draft.name.trim();
    const result = deleting
      ? await remove({ environmentId, input: { botId: draft.id, threadIds: [] } })
      : await upsert({
          environmentId,
          input: {
            bot: {
              ...draft,
              name,
              avatar: draft.avatar || Array.from(name)[0]!,
              dailyBudgetUsd: amount,
            },
          },
        });
    submitting.current = false;
    setSaving(false);
    if (result._tag === "Success") close();
    else Dialog.alert(gt`Could not update assistant`, String(squashAtomCommandFailure(result)));
  };
  const fields = [
    ["name", gt`Name`],
    ["role", gt`Role`],
    ["soul", gt`Instructions`],
    ["memory", gt`Memory`],
    ["authority", gt`Permissions`],
  ] as const;
  const modelLabel = selected
    ? `${selected.providerLabel} · ${selected.label}`
    : (draft.modelSelection?.model ?? gt`Automatic`);
  return (
    <View className="gap-4 p-4">
      <View className="flex-row justify-end gap-3">
        <Button label={gt`Cancel`} disabled={saving} onPress={close} />
        {writable && (
          <Button
            tone="primary"
            label={gt`Save`}
            loading={saving}
            disabled={!editable || invalidBudget || !draft.name.trim()}
            onPress={() => void submit(false)}
          />
        )}
      </View>
      {fields.map(([key, label]) => (
        <View key={key} className="gap-1.5">
          <Text textRole="footnote" className="text-foreground-muted">
            {label}
          </Text>
          <AppTextInput
            accessibilityLabel={label}
            editable={editable}
            value={draft[key]}
            multiline={key !== "name"}
            maxLength={key === "soul" || key === "memory" ? 20000 : 2000}
            onChangeText={(value) => setDraft((current) => ({ ...current, [key]: value }))}
          />
        </View>
      ))}
      <Menu
        accessibilityLabel={`${gt`Model`}, ${modelLabel}`}
        actions={[
          { id: "auto", title: gt`Automatic` },
          ...models
            .filter((model) => !model.isUnavailable)
            .map((model) => ({ id: model.key, title: `${model.providerLabel} · ${model.label}` })),
        ]}
        onPressAction={({ nativeEvent }) => {
          if (!editable) return;
          const modelSelection =
            models.find((model) => model.key === nativeEvent.event)?.selection ?? null;
          setDraft({ ...draft, modelSelection });
        }}
      >
        <Pressable
          disabled={!editable}
          accessibilityRole="button"
          className="min-h-14 justify-center gap-1"
        >
          <Text textRole="footnote" className="text-foreground-muted">{gt`Model`}</Text>
          <Text textRole="body" className="text-primary-text">
            {modelLabel}
          </Text>
        </Pressable>
      </Menu>
      <View className="gap-1.5">
        <Text textRole="footnote" className="text-foreground-muted">{gt`Daily budget (USD)`}</Text>
        <AppTextInput
          accessibilityLabel={gt`Daily budget (USD)`}
          editable={editable}
          value={budget}
          placeholder={gt`No limit`}
          keyboardType="decimal-pad"
          onChangeText={setBudget}
        />
        {invalidBudget && <Text className="text-danger">{gt`Enter a non-negative amount.`}</Text>}
      </View>
      {changed && (
        <Text className="text-danger">{gt`This assistant changed. Reopen it to see the latest settings.`}</Text>
      )}
      {writable && live && !initial.isChief && (
        <Button
          tone="danger"
          label={gt`Delete assistant`}
          disabled={!editable}
          onPress={() =>
            Dialog.confirm({
              title: gt`Delete assistant?`,
              message: initial.name,
              confirmText: gt`Delete`,
              destructive: true,
              onConfirm: () => void submit(true),
            })
          }
        />
      )}
    </View>
  );
}
