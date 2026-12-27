import type { Harness } from "@repo/agent-runner/protocol";
import { PLAN_PAYER_WORDS } from "./agent-refusal-words.js";
import { AGENT_PAYER, AGENT_RUNTIME, type AgentPayer, type AgentRuntime } from "./agent-wire.js";
import {
  HARNESS_SPEC,
  harnessOfProvider,
  planPayerOf,
  planPayerOfHarness,
} from "./harness-spec.js";
import type { ModelProvider } from "./models-wire.js";
import { formatUsd } from "./number-format.js";
import { PRODUCT_NAME } from "./product-name.js";
import {
  PLAN_NAME,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_STATUS,
  type ProviderKeyKind,
  planNamesOf,
  planStopped,
  type SubscriptionKeySummary,
} from "./provider-key-wire.js";

const PAYER_WORDS = {
  ...PLAN_PAYER_WORDS,
  [AGENT_PAYER.APP]: `${PRODUCT_NAME}'s API key`,
  [AGENT_PAYER.MAC_SIGN_IN]: "Mac's sign-in",
} as const satisfies Record<Exclude<AgentPayer, typeof AGENT_PAYER.API_KEY>, string>;

const PLAN_PAYER_KIND = {
  [AGENT_PAYER.CLAUDE_SUBSCRIPTION]: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
  [AGENT_PAYER.CHATGPT_SUBSCRIPTION]: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
  [AGENT_PAYER.GEMINI_SUBSCRIPTION]: PROVIDER_KEY_KIND.GEMINI_PLAN,
} as const satisfies Partial<Record<AgentPayer, ProviderKeyKind>>;

type PlanPayer = keyof typeof PLAN_PAYER_KIND;

function planPayer(payer: AgentPayer | undefined): payer is PlanPayer {
  return payer !== undefined && payer in PLAN_PAYER_KIND;
}

export function payerPlanOf(
  payer: AgentPayer | undefined,
  subscriptions: readonly SubscriptionKeySummary[] | undefined,
  subscriptionId: string | undefined,
  next: boolean,
  teammate = false,
): SubscriptionKeySummary | undefined {
  if (teammate || !planPayer(payer) || subscriptions === undefined) return undefined;
  const kind = PLAN_PAYER_KIND[payer];

  return subscriptionId !== undefined
    ? subscriptions.find((one) => one.id === subscriptionId && one.kind === kind)
    : next
      ? subscriptions
          .filter((one) => one.kind === kind)
          .toSorted((a, b) => a.position - b.position)
          .find(
            (one) =>
              (one.status === PROVIDER_KEY_STATUS.VERIFIED ||
                one.status === PROVIDER_KEY_STATUS.UNVERIFIED) &&
              !planStopped(one, Date.now()),
          )
      : undefined;
}

export function planWordsOf(
  plan: SubscriptionKeySummary,
  subscriptions: readonly SubscriptionKeySummary[],
): string {
  const { provider } = plan;
  const given = plan.label ?? plan.email;

  if (given !== undefined) return `${PLAN_NAME[provider]} (${given})`;
  const alike = subscriptions.filter((one) => one.kind === plan.kind);

  return planNamesOf(provider, alike).get(plan.id) ?? PLAN_NAME[provider];
}

export function apiKeyWords(provider: ModelProvider): string {
  return HARNESS_SPEC[harnessOfProvider(provider)].keyName;
}

const ANY_API_KEY = "API key";

const PRICED_PAYERS: ReadonlySet<AgentPayer> = new Set([AGENT_PAYER.API_KEY, AGENT_PAYER.APP]);

export const PAYER_MARK = {
  PLAN: "plan",
  KEY: "key",
  MAC: "mac",
} as const;

export type PayerMark = (typeof PAYER_MARK)[keyof typeof PAYER_MARK];

export interface PayerParts {
  readonly mark: PayerMark;
  readonly owned: boolean;
  readonly words: string;
  readonly cost: string | undefined;
  readonly masked: boolean;
}

function costWords(payer: AgentPayer, costUsd: number | undefined): string | undefined {
  if (costUsd === undefined) return undefined;

  if (PRICED_PAYERS.has(payer)) return `${formatUsd(costUsd)} so far`;

  if (!planPayer(payer) || costUsd === 0) return undefined;

  return `${formatUsd(costUsd)} at API prices`;
}

export function agentPayerParts(
  payer: AgentPayer | undefined,
  provider: ModelProvider | undefined,
  costUsd: number | undefined,
  planWords?: string | undefined,
): PayerParts | undefined {
  if (payer === undefined) return undefined;

  const plan =
    payer === AGENT_PAYER.API_KEY
      ? provider === undefined
        ? ANY_API_KEY
        : apiKeyWords(provider)
      : PAYER_WORDS[payer];

  const named = planPayer(payer) && planWords !== undefined ? planWords : plan;

  const mark = planPayer(payer)
    ? PAYER_MARK.PLAN
    : payer === AGENT_PAYER.MAC_SIGN_IN
      ? PAYER_MARK.MAC
      : PAYER_MARK.KEY;

  return {
    mark,
    owned: payer !== AGENT_PAYER.APP,
    words: named,
    cost: costWords(payer, costUsd),
    masked: named !== plan,
  };
}

export function payerWords(parts: PayerParts, teammate?: string | undefined): string {
  if (!parts.owned) return parts.words;

  return `${teammate === undefined ? "Your" : `${teammate}’s`} ${parts.words}`;
}

export interface Paying {
  readonly payer: AgentPayer | undefined;
  readonly subscriptionId: string | undefined;
  readonly next: boolean;
}

function paysFor(payer: AgentPayer, harness: Harness, runtime: AgentRuntime | undefined): boolean {
  if (planPayer(payer)) return planPayerOfHarness(harness) === payer;

  if (payer !== AGENT_PAYER.API_KEY) return true;

  return runtime === undefined || runtime === AGENT_RUNTIME.RETIRED || runtime === harness;
}

export function payingOf({
  recorded,
  subscriptionId,
  runtime,
  provider,
}: {
  readonly recorded: AgentPayer | undefined;
  readonly subscriptionId: string | undefined;
  readonly runtime: AgentRuntime | undefined;
  readonly provider: ModelProvider | undefined;
}): Paying {
  const harness = provider === undefined ? undefined : harnessOfProvider(provider);

  if (recorded !== undefined && (harness === undefined || paysFor(recorded, harness, runtime)))
    return { payer: recorded, subscriptionId, next: false };

  const unrouted =
    recorded === undefined && (runtime === undefined || runtime === AGENT_RUNTIME.RETIRED);

  return {
    payer: unrouted || harness === undefined ? planPayerOf(runtime) : planPayerOfHarness(harness),
    subscriptionId: undefined,
    next: true,
  };
}
