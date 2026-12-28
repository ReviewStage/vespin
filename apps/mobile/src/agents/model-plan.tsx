import { CREDENTIAL_WORDS } from "@repo/features/agent-credentials-model";
import { PAYER_MARK } from "@repo/features/agent-payer-model";
import { harnessNameOf } from "@repo/features/agent-runtime-models";
import type { ModelProvider } from "@repo/features/models-wire";
import { planUsageMeters } from "@repo/features/plan-usage-model";
import { outOfRoomWords, providerOutOfRoomWords } from "@repo/features/provider-room-model";
import {
  GLYPH,
  ListSection,
  type ModelChoices,
  type ModelOption,
  NoteRow,
  type PickOption,
  PUSH_ROW_GOES,
  PushRow,
  useMinute,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { useAgentKeys, useManageChatGptUsage } from "../agent-keys/agent-keys.js";
import { PlanMeterRows } from "../plan-meter-rows.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import type { ModelPaying } from "./use-agent-usage.js";

const FOOTER_JOINED = " · ";

const MANAGE_USAGE_ROW_ID = "model-manage-usage";

function connectWords(provider: ModelProvider): string {
  return `Connect ${harnessNameOf(provider)}`;
}

function unconnected(models: readonly ModelOption[], provider: ModelProvider): boolean {
  return models.some((model) => model.provider === provider && model.disabled === true);
}

export function useConnectProvider(): (provider: ModelProvider) => void {
  const router = useRouter();

  return (provider) =>
    router.push({ pathname: SETTINGS_ROUTE.PROVIDER, params: { provider } }, { withAnchor: true });
}

export function useFreshKeys(shown: boolean): void {
  const { retry } = useAgentKeys(false);

  useEffect(() => {
    if (shown) retry();
  }, [shown, retry]);
}

export function ModelPlanSection({
  paying,
  models,
  onConnect,
}: {
  readonly paying: ModelPaying;
  readonly models: readonly ModelOption[];
  readonly onConnect: (provider: ModelProvider) => void;
}) {
  const now = useMinute();
  const manageUsage = useManageChatGptUsage();
  const { payer, provider, plan, managesUsage } = paying;

  if (provider !== undefined && unconnected(models, provider)) {
    return (
      <ListSection>
        <PushRow
          label={connectWords(provider)}
          goes={PUSH_ROW_GOES.PAGE}
          onPress={() => onConnect(provider)}
        />
      </ListSection>
    );
  }

  if (payer === undefined) return null;
  const meters = plan === undefined ? undefined : planUsageMeters(plan, now);

  const footer = [plan === undefined ? undefined : outOfRoomWords(plan, now), meters?.updated]
    .filter((words) => words !== undefined)
    .join(FOOTER_JOINED);

  return (
    <ListSection footer={footer === "" ? undefined : footer} footerComesAndGoes>
      <NoteRow
        harness={payer.mark === PAYER_MARK.PLAN ? provider : undefined}
        symbol={payer.mark === PAYER_MARK.MAC ? GLYPH.MAC : GLYPH.KEY}
        words={payer.whose}
        line={payer.cost}
      />
      {meters === undefined ? null : <PlanMeterRows rows={meters.rows} now={now} />}
      {managesUsage ? (
        <PushRow
          label={CREDENTIAL_WORDS.MANAGE_USAGE}
          goes={PUSH_ROW_GOES.OUT}
          onPress={manageUsage}
          testId={MANAGE_USAGE_ROW_ID}
        />
      ) : null}
    </ListSection>
  );
}

type SheetPlan = Pick<ModelChoices, "plan" | "standingOf"> & { readonly onDismissed: () => void };

export function useSheetPlan({
  paying,
  models,
  shown,
  pops,
  dismiss,
}: {
  readonly paying: ModelPaying;
  readonly models: readonly ModelOption[];
  readonly shown: boolean;
  readonly pops: boolean;
  readonly dismiss: () => void;
}): SheetPlan {
  const connect = useConnectProvider();
  const connecting = useRef<ModelProvider | undefined>(undefined);
  const { keys, provider: chosen } = paying;
  const now = useMinute();
  useFreshKeys(shown && paying.own);

  const onConnect = (provider: ModelProvider) => {
    dismiss();

    if (pops) connect(provider);
    else connecting.current = provider;
  };

  return {
    plan: <ModelPlanSection paying={paying} models={models} onConnect={onConnect} />,
    standingOf: (provider) => {
      if (provider === chosen) return {};

      if (unconnected(models, provider)) {
        return { connect: { label: connectWords(provider), onPress: () => onConnect(provider) } };
      }

      return { line: keys === undefined ? undefined : providerOutOfRoomWords(keys, provider, now) };
    },
    onDismissed: () => {
      const provider = connecting.current;
      connecting.current = undefined;

      if (provider !== undefined) connect(provider);
    },
  };
}

export function menuModelOptions(
  models: readonly ModelOption[],
  { keys }: ModelPaying,
  now: number,
): readonly PickOption[] {
  return models.map((model) => ({
    ...model,
    act:
      model.disabled === true
        ? connectWords(model.provider)
        : keys === undefined
          ? undefined
          : providerOutOfRoomWords(keys, model.provider, now),
  }));
}
