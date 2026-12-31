import {
  CREDENTIAL_WORDS,
  credentialsOf,
  HARNESS_PLAN,
  keepsPlan,
  keyLineWords,
  keysOf,
  type PlanProvider,
  planLineWords,
  planProblemWords,
  planStanding,
  plansOf,
} from "@repo/features/agent-credentials-model";
import { PAYER_MARK } from "@repo/features/agent-payer-model";
import { harnessNameOf } from "@repo/features/agent-runtime-models";
import type { ModelProvider } from "@repo/features/models-wire";
import { percentWords, planUsageMeters } from "@repo/features/plan-usage-model";
import {
  apiKeyName,
  PROVIDER_KEY_KIND,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
  planNamesOf,
  planStopped,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import {
  outOfRoomWords,
  providerOutOfRoomWords,
  providerUsage,
} from "@repo/features/provider-room-model";
import {
  GLYPH,
  ListSection,
  type ModelChoices,
  type ModelOption,
  NoteRow,
  type PickOption,
  PUSH_ROW_GOES,
  PushRow,
  ROW_GROUND,
  STANDING_TONE,
  useMinute,
  ValueRow,
} from "@repo/ui-native";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { useAgentKeys, useManageChatGptUsage } from "../agent-keys/agent-keys.js";
import { PlanMeterRows } from "../plan-meter-rows.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { type ModelPaying, WORKSPACE_KEY } from "./use-agent-usage.js";

const CONNECT = "Connect";

const FOOTER_JOINED = " · ";

const MANAGE_USAGE_ROW_ID = "model-manage-usage";

function connectWords(provider: ModelProvider): string {
  return `${CONNECT} ${harnessNameOf(provider)}`;
}

function unconnected(models: readonly ModelOption[], provider: ModelProvider): boolean {
  return models.some((model) => model.provider === provider && model.disabled === true);
}

export function useOpenPlansAndKeys(): () => void {
  const router = useRouter();

  return () => router.push(SETTINGS_ROUTE.PLANS_AND_KEYS, { withAnchor: true });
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
  readonly onConnect: () => void;
}) {
  const now = useMinute();
  const manageUsage = useManageChatGptUsage();
  const { payer, provider, plan, managesUsage } = paying;

  if (provider !== undefined && unconnected(models, provider)) {
    return (
      <ListSection>
        <PushRow label={connectWords(provider)} goes={PUSH_ROW_GOES.PAGE} onPress={onConnect} />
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

function PlanUsageSection({
  provider,
  plan,
  name,
}: {
  readonly provider: PlanProvider;
  readonly plan: SubscriptionKeySummary;
  readonly name: string;
}) {
  const now = useMinute();
  const manageUsage = useManageChatGptUsage();
  const meters = planStanding(plan) ? planUsageMeters(plan, now) : undefined;

  const status = planStopped(plan, now)
    ? planLineWords(provider, plan, now)
    : planProblemWords(provider, plan, now);

  return (
    <ListSection footer={meters?.updated}>
      <NoteRow ground={ROW_GROUND.SYSTEM} harness={provider} words={name} line={status} />
      {meters === undefined ? null : (
        <PlanMeterRows rows={meters.rows} now={now} ground={ROW_GROUND.SYSTEM} />
      )}
      {plan.stopAtPercent !== undefined ? (
        <ValueRow
          ground={ROW_GROUND.SYSTEM}
          label={CREDENTIAL_WORDS.USAGE_CAP_TITLE}
          value={percentWords(plan.stopAtPercent)}
        />
      ) : null}
      {plan.kind === PROVIDER_KEY_KIND.CHATGPT_OAUTH ? (
        <PushRow
          ground={ROW_GROUND.SYSTEM}
          label={CREDENTIAL_WORDS.MANAGE_USAGE}
          goes={PUSH_ROW_GOES.OUT}
          onPress={manageUsage}
          testId={MANAGE_USAGE_ROW_ID}
        />
      ) : null}
    </ListSection>
  );
}

function KeyUsageSection({
  provider,
  held,
  name,
}: {
  readonly provider: ModelProvider;
  readonly held: ProviderKeySummary;
  readonly name: string;
}) {
  const now = useMinute();

  return (
    <ListSection>
      <NoteRow
        ground={ROW_GROUND.SYSTEM}
        symbol={GLYPH.KEY}
        words={name}
        line={keyLineWords(provider, held, now)}
      />
    </ListSection>
  );
}

function ProviderUsageSections({
  provider,
  keys,
}: {
  readonly provider: ModelProvider;
  readonly keys: ProviderKeysAnswer;
}) {
  const plans = plansOf(keys, provider);
  const names = planNamesOf(provider, plans);
  const workspaceKeys = (keys.workspaceKeys ?? []).filter((key) => key.provider === provider);

  return (
    <>
      {credentialsOf(plans, keysOf(keys, provider)).map((credential) =>
        "key" in credential ? (
          <KeyUsageSection
            key={credential.id}
            provider={provider}
            held={credential.key}
            name={apiKeyName(credential.key)}
          />
        ) : keepsPlan(provider) ? (
          <PlanUsageSection
            key={credential.id}
            provider={provider}
            plan={credential.plan}
            name={names.get(credential.plan.id) ?? HARNESS_PLAN[provider].planName}
          />
        ) : null,
      )}
      {workspaceKeys.map((key) => (
        <KeyUsageSection
          key={`workspace-${key.id ?? key.hint}`}
          provider={provider}
          held={key}
          name={WORKSPACE_KEY}
        />
      ))}
    </>
  );
}

type SheetPlan = Pick<ModelChoices, "standingOf"> & { readonly onDismissed: () => void };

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
  const openKeys = useOpenPlansAndKeys();
  const opening = useRef(false);
  const { keys, payer, provider: chosen } = paying;
  const now = useMinute();
  useFreshKeys(shown && paying.own);

  const connect = () => {
    dismiss();

    if (pops) openKeys();
    else opening.current = true;
  };

  return {
    standingOf: (provider) => {
      if (unconnected(models, provider)) {
        return {
          words: CONNECT,
          tone: STANDING_TONE.LINK,
          page: (
            <ListSection>
              <PushRow
                ground={ROW_GROUND.SYSTEM}
                label={connectWords(provider)}
                goes={PUSH_ROW_GOES.PAGE}
                onPress={connect}
              />
            </ListSection>
          ),
        };
      }

      const usage = keys === undefined ? undefined : providerUsage(keys, provider, now);

      if (keys !== undefined && usage !== undefined) {
        const { words, usedPercent, attention } = usage;

        return {
          words,
          usedPercent,
          tone: attention ? STANDING_TONE.ATTENTION : STANDING_TONE.NOTE,
          page: <ProviderUsageSections provider={provider} keys={keys} />,
        };
      }

      return provider === chosen && payer !== undefined
        ? { words: payer.whose, tone: STANDING_TONE.NOTE }
        : undefined;
    },
    onDismissed: () => {
      const opens = opening.current;
      opening.current = false;

      if (opens) openKeys();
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
    act: keys === undefined ? undefined : providerOutOfRoomWords(keys, model.provider, now),
  }));
}
