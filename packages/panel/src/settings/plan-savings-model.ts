import { PLAN_PAYER_WORDS } from "@repo/features/agent-refusal-words";
import type { BillingPlanPayer, BillingTokensAnswer } from "@repo/features/billing-wire";
import { formatCompact, formatUsd } from "@repo/features/number-format";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { formatDayRange } from "@repo/features/time-format";
import { andList } from "@repo/features/words";
import { MICRO_USD_PER_USD } from "./usage-format.js";

export const SAVINGS_SCOPE = {
  OWN: "own",
  MEMBER: "member",
  WORKSPACE: "workspace",
} as const;

export type SavingsScope =
  | { readonly kind: typeof SAVINGS_SCOPE.OWN }
  | { readonly kind: typeof SAVINGS_SCOPE.MEMBER; readonly name: string }
  | { readonly kind: typeof SAVINGS_SCOPE.WORKSPACE };

export interface PlanSavingsLines {
  readonly figure: string;
  readonly headline: string;
  readonly pictured: string;
  readonly period: string;
  readonly unpriced: string | undefined;
  readonly share: string;
}

const PLAN_SUFFIX = / plan$/u;

const AT_API_PRICES = "at API prices";

function planWords(payers: ReadonlySet<BillingPlanPayer>): string {
  const words = [...payers].map((payer) => PLAN_PAYER_WORDS[payer]);

  if (words.length === 1 && words[0] !== undefined) return words[0];

  return `${andList(words.map((word) => word.replace(PLAN_SUFFIX, "")))} plans`;
}

interface Possessive {
  readonly shown: string;
  readonly shared: string;
}

function whose(scope: SavingsScope): Possessive {
  switch (scope.kind) {
    case SAVINGS_SCOPE.OWN:
      return { shown: "your", shared: "my" };
    case SAVINGS_SCOPE.MEMBER:
      return { shown: `${scope.name}'s`, shared: `${scope.name}'s` };
    case SAVINGS_SCOPE.WORKSPACE:
      return { shown: "your team's", shared: "our" };
  }
}

export function planSavingsLines(
  answer: Pick<BillingTokensAnswer, "from" | "to" | "plans">,
  member: string | undefined,
  scope: SavingsScope,
): PlanSavingsLines | undefined {
  const plans = (answer.plans ?? []).filter(
    (plan) => member === undefined || plan.userId === member,
  );

  let microUsd = 0;
  let tokens = 0;
  let unpricedTokens = 0;
  const payers = new Set<BillingPlanPayer>();

  for (const plan of plans) {
    unpricedTokens += plan.unpricedTokens;

    if (plan.listPriceMicroUsd === null || plan.listPriceMicroUsd <= 0) continue;
    microUsd += plan.listPriceMicroUsd;
    tokens += plan.tokens - plan.unpricedTokens;
    payers.add(plan.payer);
  }

  if (microUsd <= 0) return undefined;
  const figure = formatUsd(microUsd / MICRO_USD_PER_USD);
  const plan = planWords(payers);
  const owner = whose(scope);
  const period = formatDayRange(answer.from, answer.to);
  const used = formatCompact(tokens);

  return {
    figure,
    headline: `${AT_API_PRICES} for ${used} tokens on ${owner.shown} ${plan}`,
    pictured: `${AT_API_PRICES} for ${used} tokens on ${owner.shared} ${plan}`,
    period,
    unpriced:
      unpricedTokens > 0
        ? `Leaves out ${formatCompact(unpricedTokens)} tokens on models with no API price.`
        : undefined,
    share: `${owner.shared.charAt(0).toUpperCase()}${owner.shared.slice(1)} ${PRODUCT_NAME} agents used ${used} tokens on ${owner.shared} ${plan} (${period}): ${figure} ${AT_API_PRICES}.`,
  };
}
