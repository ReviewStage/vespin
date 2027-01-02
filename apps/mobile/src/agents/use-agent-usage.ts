import {
  agentPayerParts,
  type PayerParts,
  payerPlanOf,
  payerWords,
  payingOf,
  planWordsOf,
} from "@repo/features/agent-payer-model";
import { teammateRef } from "@repo/features/agent-starter";
import { type AgentCost, agentCost } from "@repo/features/agent-usage-model";
import {
  AGENT_CREDENTIAL_SOURCE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentContext,
  type AgentKind,
  type AgentPayer,
  type ListedAgent,
} from "@repo/features/agent-wire";
import { providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import type { ProviderKeysAnswer, SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { keysBeside, type NextPayer, nextPayer } from "@repo/features/provider-room-model";
import type { DescriptionEditor } from "@repo/features/task-wire";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { useMinute } from "@repo/ui-native";
import { useAgentKeys } from "../agent-keys/agent-keys.js";
import { useAppState } from "../host/use-app-state.js";
import { WORKSPACE_KEY } from "./payer-words.js";
import { useHeldTranscript } from "./use-agent.js";

const ON_MACHINE_LOGIN: NextPayer = {
  payer: AGENT_PAYER.MAC_SIGN_IN,
  plan: undefined,
  workspace: false,
};

interface ShownPayer {
  readonly payer: (PayerParts & { readonly whose: string }) | undefined;
  readonly provider: ModelProvider | undefined;
  readonly plan: SubscriptionKeySummary | undefined;
  readonly managesUsage: boolean;
}

export interface ModelPaying extends ShownPayer {
  readonly own: boolean;
  readonly paidBy: string | undefined;
  readonly keys: ProviderKeysAnswer | undefined;
}

export interface AgentPaying extends ModelPaying {
  readonly recorded: AgentPayer | undefined;
  readonly teammate: DescriptionEditor | undefined;
  readonly workspaceKey: boolean;
}

export interface AgentUsageShown {
  readonly context: AgentContext | undefined;
  readonly cost: AgentCost | undefined;
}

function nextShown(
  next: NextPayer | undefined,
  provider: ModelProvider | undefined,
  keys: ProviderKeysAnswer | undefined,
): ShownPayer {
  const plan = next?.plan;
  const planWords = plan === undefined ? undefined : planWordsOf(plan, keys?.subscriptions ?? []);
  const parts = agentPayerParts(next?.payer, provider, planWords);

  return {
    payer:
      parts === undefined
        ? undefined
        : { ...parts, whose: next?.workspace === true ? WORKSPACE_KEY : payerWords(parts) },
    provider,
    plan,
    managesUsage: next?.payer === AGENT_PAYER.CHATGPT_SUBSCRIPTION,
  };
}

function keysPaying(
  answer: ProviderKeysAnswer | undefined,
  kind: AgentKind | undefined,
): ProviderKeysAnswer | undefined {
  return answer === undefined || kind !== AGENT_KIND.MANAGER
    ? answer
    : { ...answer, workspaceKeys: [] };
}

export function useStartPaying(
  workspaceId: string | undefined,
  provider: ModelProvider | undefined,
  device: { readonly providers: readonly ModelProvider[] } | undefined,
  kind?: AgentKind | undefined,
): ModelPaying {
  const answer = keysPaying(useAgentKeys(true, workspaceId).answer, kind);
  const now = useMinute();
  const keys = answer === undefined ? undefined : keysBeside(answer, device?.providers ?? []);

  if (provider !== undefined && device?.providers.includes(provider) === true) {
    return { ...nextShown(ON_MACHINE_LOGIN, provider, answer), own: true, paidBy: undefined, keys };
  }

  const next =
    keys === undefined || provider === undefined ? undefined : nextPayer(keys, provider, now);

  return { ...nextShown(next, provider, keys), own: true, paidBy: undefined, keys };
}

export function useAgentPaying(agentId: string, agent: ListedAgent | undefined): AgentPaying {
  const now = useMinute();
  const word = useHeldTranscript(agentId)?.rows?.word;
  const readerId = useAppState(selectInboxReader);
  const teammate = teammateRef(agent?.startedBy, readerId);
  const own = readerId !== undefined && agent?.startedBy?.userId === readerId;
  const answer = useAgentKeys(own, agent?.workspaceId).answer;
  const { payer, usage, payerSubscriptionId } = word ?? {};
  const recorded = payer ?? usage?.payer;
  const provider = agent === undefined ? undefined : providerOf(agent.model);
  const onDevice = agent?.machine === AGENT_MACHINE.DEVICE;
  const onWorkspace = agent?.credentialSource === AGENT_CREDENTIAL_SOURCE.WORKSPACE;
  const keys = own && !onDevice && !onWorkspace ? keysPaying(answer, agent?.kind) : undefined;

  const standing = {
    own,
    paidBy: onWorkspace ? undefined : teammate?.name,
    keys,
    recorded,
    teammate,
    workspaceKey: false,
  };

  if (agent === undefined) {
    return { ...standing, ...nextShown(undefined, undefined, undefined) };
  }

  const paying = payingOf({
    recorded,
    subscriptionId: payerSubscriptionId,
    runtime: agent.runtime,
    provider,
  });

  if (paying.next && own && onDevice) {
    return { ...standing, ...nextShown(ON_MACHINE_LOGIN, provider, undefined) };
  }

  if (paying.next && keys !== undefined && provider !== undefined) {
    return { ...standing, ...nextShown(nextPayer(keys, provider, now), provider, keys) };
  }

  const subscriptions = answer?.subscriptions;
  const plan = payerPlanOf(paying.payer, subscriptions, paying.subscriptionId, paying.next, !own);
  const planWords = plan === undefined ? undefined : planWordsOf(plan, subscriptions ?? []);

  const parts = agentPayerParts(
    onWorkspace && paying.next ? AGENT_PAYER.API_KEY : paying.payer,
    provider,
    planWords,
  );

  const known = own || teammate !== undefined;
  const workspaceKey = onWorkspace && (paying.next || paying.payer === AGENT_PAYER.API_KEY);

  return {
    ...standing,
    workspaceKey,
    payer:
      parts === undefined
        ? undefined
        : {
            ...parts,
            whose: workspaceKey
              ? WORKSPACE_KEY
              : known
                ? payerWords(parts, teammate?.name)
                : parts.words,
          },
    provider,
    plan: workspaceKey ? undefined : plan,
    managesUsage: own && !workspaceKey && paying.payer === AGENT_PAYER.CHATGPT_SUBSCRIPTION,
  };
}

export function useAgentUsage(
  agentId: string,
  agent: ListedAgent | undefined,
): AgentUsageShown | undefined {
  const word = useHeldTranscript(agentId)?.rows?.word;

  if (agent === undefined) return undefined;
  const context = word?.context;
  const cost = agentCost(word?.usage);

  if (word !== undefined && context === undefined && cost === undefined) return undefined;

  return { context, cost };
}
