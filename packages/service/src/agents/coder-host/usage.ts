import type { TurnUsageRow } from "@repo/database/models/agent-store";
import {
  type UsageShare,
  type UsageTotals,
  usageSharesOf,
} from "@repo/database/models/conversation-usage";
import type { AgentUsage } from "@repo/features/agent-wire";
import { type PricedModel, pricedModels, tokensCostUsd } from "../../providers/model-catalog.js";

const USD_DECIMALS = 6;

function costsOfShares(
  shares: readonly UsageShare[],
  offered: readonly PricedModel[],
): readonly (number | undefined)[] {
  const priced = pricedModels(offered);

  return shares.map((share) => {
    const pricing = priced.find((model) => model.id === share.model)?.pricing;

    return pricing === undefined ? undefined : tokensCostUsd(pricing, share);
  });
}

function summedCost(costs: readonly number[]): number {
  return costs.reduce((sum, cost) => sum + cost, 0);
}

function roundedUsd(costUsd: number): number {
  return Number(costUsd.toFixed(USD_DECIMALS));
}

export function costOfTurns(
  rows: readonly TurnUsageRow[],
  offered: readonly PricedModel[],
): number | undefined {
  const costs = costsOfShares(rows.flatMap(usageSharesOf), offered);
  const known = costs.filter((cost) => cost !== undefined);

  return known.length < costs.length ? undefined : summedCost(known);
}

export function usageOfTotals(
  totals: UsageTotals,
  offered: readonly PricedModel[],
): AgentUsage | undefined {
  if (totals.whole.turns === 0) return undefined;
  const costs = costsOfShares(totals.shares, offered);
  const known = costs.filter((cost) => cost !== undefined);
  const partial = known.length < costs.length;

  return {
    inputTokens: totals.whole.inputTokens,
    outputTokens: totals.whole.outputTokens,
    cachedInputTokens: totals.whole.cachedInputTokens,
    ...(partial && known.length === 0 ? undefined : { costUsd: roundedUsd(summedCost(known)) }),
    ...(partial ? { costPartial: true } : undefined),
    shares: totals.shares.map(({ model, payer, ...tokens }, index) => {
      const costUsd = costs[index];

      return {
        ...tokens,
        ...(model === null ? undefined : { model }),
        ...(payer === null ? undefined : { payer }),
        ...(costUsd === undefined ? undefined : { costUsd: roundedUsd(costUsd) }),
      };
    }),
  };
}
