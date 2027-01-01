import { CREDENTIAL_WORDS, keysOf, plansOf } from "@repo/features/agent-credentials-model";
import { PAYER_MARK } from "@repo/features/agent-payer-model";
import { harnessNameOf } from "@repo/features/agent-runtime-models";
import type { ModelProvider } from "@repo/features/models-wire";
import { planUsageMeters } from "@repo/features/plan-usage-model";
import {
  outOfRoomWords,
  providerOutOfRoomWords,
  providerUsage,
} from "@repo/features/provider-room-model";
import {
  ConnectionRow,
  GLYPH,
  ListSection,
  type ModelChoices,
  type ModelOption,
  NoteRow,
  type PickOption,
  PUSH_ROW_GOES,
  PushRow,
  ROW_GROUND,
  type RowGround,
  STANDING_TONE,
  useMinute,
} from "@repo/ui-native";
import { type Href, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import {
  AllCredentialSections,
  ProviderUsageSections,
  useAgentKeys,
  useManageChatGptUsage,
  WorkspaceKeyCards,
} from "../agent-keys/agent-keys.js";
import { type KeysPlace, KeysPlaceContext } from "../agent-keys/keys-place.js";
import { useChosenWorkspace } from "../chosen-workspace.js";
import { useWorkspaces } from "../host/use-app-state.js";
import { useMemberPictures } from "../member-pictures.js";
import { PlanMeterRows } from "../plan-meter-rows.js";
import { SETTINGS_ROUTE } from "../settings-button.js";
import { WORKSPACE_KEY } from "./payer-words.js";
import type { AgentPaying, ModelPaying } from "./use-agent-usage.js";

const CONNECT = "Connect";

const PAID_BY = "Paid by";

const FOOTER_JOINED = " · ";

const MANAGE_USAGE_ROW_ID = "model-manage-usage";

function connectWords(provider: ModelProvider): string {
  return `${CONNECT} ${harnessNameOf(provider)}`;
}

function unconnected(models: readonly ModelOption[], provider: ModelProvider): boolean {
  return models.some((model) => model.provider === provider && model.disabled === true);
}

export function useOpenPlansAndKeys(workspaceId?: string | undefined): () => void {
  const router = useRouter();
  const { choose } = useChosenWorkspace(useWorkspaces());

  return () => {
    if (workspaceId !== undefined) choose(workspaceId);
    router.push(SETTINGS_ROUTE.PLANS_AND_KEYS, { withAnchor: true });
  };
}

export function useFreshKeys(shown: boolean, workspaceId?: string | undefined): void {
  const { retry } = useAgentKeys(false, workspaceId);

  useEffect(() => {
    if (shown) retry();
  }, [shown, retry]);
}

interface ModelPlanProps {
  readonly paying: ModelPaying;
  readonly models: readonly ModelOption[];
  readonly onConnect: () => void;
}

function ConnectSection({
  provider,
  ground,
  onConnect,
}: {
  readonly provider: ModelProvider;
  readonly ground?: RowGround | undefined;
  readonly onConnect: () => void;
}) {
  return (
    <ListSection>
      <PushRow
        ground={ground}
        label={connectWords(provider)}
        goes={PUSH_ROW_GOES.PAGE}
        onPress={onConnect}
      />
    </ListSection>
  );
}

export function ModelPlanSection({ paying, models, onConnect }: ModelPlanProps) {
  const now = useMinute();
  const manageUsage = useManageChatGptUsage();
  const { own, payer, provider, plan, managesUsage } = paying;

  if (own && provider !== undefined && unconnected(models, provider)) {
    return <ConnectSection provider={provider} onConnect={onConnect} />;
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

function useWorkspaceKeysPlace(workspaceId: string | undefined): KeysPlace {
  const router = useRouter();
  const { chosen, choose } = useChosenWorkspace(useWorkspaces());

  return {
    workspaceId: workspaceId ?? chosen?.id,
    open: (route) => {
      if (workspaceId !== undefined) choose(workspaceId);
      router.push(route);
    },
  };
}

export function UsageCredentialSections({
  workspaceId,
  paying,
  models,
  onConnect,
}: Omit<ModelPlanProps, "paying"> & {
  readonly workspaceId: string | undefined;
  readonly paying: AgentPaying;
}) {
  const { own, payer, provider, workspaceKey } = paying;
  const place = useWorkspaceKeysPlace(workspaceId);
  const { answer } = useAgentKeys(own || workspaceKey, workspaceId);

  const workspaceKeys = workspaceKey
    ? (answer?.workspaceKeys ?? []).filter((key) => key.provider === provider)
    : [];

  const bare =
    provider !== undefined &&
    answer !== undefined &&
    (workspaceKey
      ? workspaceKeys.length === 0
      : plansOf(answer, provider).length + keysOf(answer, provider).length === 0);

  const settingsDraws = own && !workspaceKey && payer?.owned === true;

  return (
    <KeysPlaceContext value={place}>
      {own && bare && unconnected(models, provider) ? (
        <ConnectSection provider={provider} ground={ROW_GROUND.SYSTEM} onConnect={onConnect} />
      ) : provider !== undefined && workspaceKeys.length > 0 ? (
        <WorkspaceKeyCards provider={provider} keys={workspaceKeys} />
      ) : settingsDraws && payer.mark !== PAYER_MARK.MAC ? null : (
        <PayerCard workspaceId={workspaceId} paying={paying} />
      )}
      {own ? <AllCredentialSections /> : null}
    </KeysPlaceContext>
  );
}

function PayerCard({
  workspaceId,
  paying: { payer, provider, teammate, workspaceKey },
}: {
  readonly workspaceId: string | undefined;
  readonly paying: AgentPaying;
}) {
  const pictureOf = useMemberPictures(workspaceId);

  if (payer === undefined) return null;
  const owner = payer.owned && !workspaceKey ? teammate : undefined;
  const mac = payer.mark === PAYER_MARK.MAC;

  return (
    <ListSection
      title={owner?.name}
      owner={
        owner === undefined
          ? undefined
          : { person: { name: owner.name, picture: pictureOf(owner.userId) } }
      }
    >
      <ConnectionRow
        ground={ROW_GROUND.SYSTEM}
        harness={mac || !payer.owned ? undefined : provider}
        symbol={mac ? GLYPH.MAC : GLYPH.KEY}
        name={workspaceKey ? WORKSPACE_KEY : payer.words}
        lines={[]}
      />
    </ListSection>
  );
}

type SheetPlan = Pick<ModelChoices, "standingOf"> & { readonly onDismissed: () => void };

export function useSheetPlan({
  workspaceId,
  paying,
  models,
  shown,
  pops,
  dismiss,
}: {
  readonly workspaceId: string | undefined;
  readonly paying: ModelPaying;
  readonly models: readonly ModelOption[];
  readonly shown: boolean;
  readonly pops: boolean;
  readonly dismiss: () => void;
}): SheetPlan {
  const openKeys = useOpenPlansAndKeys(workspaceId);
  const keysPlace = useWorkspaceKeysPlace(workspaceId);
  const opening = useRef<(() => void) | undefined>(undefined);
  const { keys, paidBy, payer, provider: chosen } = paying;
  const now = useMinute();
  useFreshKeys(shown && paying.own, workspaceId);

  const leaveFor = (open: () => void) => {
    dismiss();

    if (pops) open();
    else opening.current = open;
  };

  const place = {
    ...keysPlace,
    open: (route: Href) => leaveFor(() => keysPlace.open(route)),
  };

  return {
    standingOf: (provider) => {
      if (paidBy !== undefined) {
        return { words: `${PAID_BY} ${paidBy}`, tone: STANDING_TONE.NOTE };
      }

      if (unconnected(models, provider)) {
        return { words: CONNECT, tone: STANDING_TONE.LINK, onPress: () => leaveFor(openKeys) };
      }

      const usage = keys === undefined ? undefined : providerUsage(keys, provider, now);

      if (keys !== undefined && usage !== undefined) {
        const { words, usedPercent, attention } = usage;

        return {
          words,
          usedPercent,
          tone: attention ? STANDING_TONE.ATTENTION : STANDING_TONE.NOTE,
          page: (
            <KeysPlaceContext value={place}>
              <ProviderUsageSections
                provider={provider}
                workspaceKeys={(keys.workspaceKeys ?? []).filter(
                  (key) => key.provider === provider,
                )}
              />
            </KeysPlaceContext>
          ),
        };
      }

      return provider === chosen && payer !== undefined
        ? { words: payer.whose, tone: STANDING_TONE.NOTE }
        : undefined;
    },
    onDismissed: () => {
      const open = opening.current;
      opening.current = undefined;
      open?.();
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
