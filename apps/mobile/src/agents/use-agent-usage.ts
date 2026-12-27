import {
  agentPayerParts,
  type PayerParts,
  payerPlanOf,
  payerWords,
  payingOf,
  planWordsOf,
} from "@repo/features/agent-payer-model";
import { teammateStarter } from "@repo/features/agent-starter";
import type { AgentContext, ListedAgent } from "@repo/features/agent-wire";
import { providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import type { SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useAgentKeys } from "../agent-keys/agent-keys.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHeldTranscript } from "./use-agent.js";

export interface AgentUsageShown {
  readonly payer: (PayerParts & { readonly whose: string }) | undefined;
  readonly provider: ModelProvider | undefined;
  readonly plan: SubscriptionKeySummary | undefined;
  readonly context: AgentContext | undefined;
}

export function useAgentUsage(
  agentId: string,
  agent: ListedAgent | undefined,
): AgentUsageShown | undefined {
  const word = useHeldTranscript(agentId)?.rows?.word;
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const teammate = teammateStarter(agent?.startedBy, readerId);
  const own = readerId !== undefined && agent?.startedBy?.userId === readerId;
  const subscriptions = useAgentKeys(own, agent?.workspaceId).answer?.subscriptions;

  if (agent === undefined) return undefined;
  const { payer, usage, payerSubscriptionId, context } = word ?? {};
  const provider = providerOf(agent.model);

  const paying = payingOf({
    recorded: payer ?? usage?.payer,
    subscriptionId: payerSubscriptionId,
    runtime: agent.runtime,
    provider,
  });

  const plan = payerPlanOf(paying.payer, subscriptions, paying.subscriptionId, paying.next, !own);

  const planWords = plan === undefined ? undefined : planWordsOf(plan, subscriptions ?? []);
  const parts = agentPayerParts(paying.payer, provider, usage?.costUsd, planWords);

  if (word !== undefined && parts === undefined && context === undefined) return undefined;

  const known = own || teammate !== undefined;

  return {
    payer:
      parts === undefined
        ? undefined
        : { ...parts, whose: known ? payerWords(parts, teammate) : parts.words },
    provider,
    plan,
    context,
  };
}
