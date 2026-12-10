import type { TurnUsageRow } from "@repo/database/models/agent-store";
import {
  type UsageShare,
  type UsageTotals,
  usageSharesOf,
} from "@repo/database/models/conversation-usage";
import type { AgentUsage } from "@repo/features/agent-wire";
import { type PricedModel, pricedModels, tokensCostUsd } from "../../providers/model-catalog.js";

const USD_DECIMALS = 6;

function costOfShares(
  shares: readonly UsageShare[],
  offered: readonly PricedModel[],
): number | undefined {
  const priced = pricedModels(offered);
  let costUsd = 0;

  for (const share of shares) {
    const pricing = priced.find((model) => model.id === share.model)?.pricing;

    if (pricing === undefined) return undefined;
    costUsd += tokensCostUsd(pricing, share);
  }

  return costUsd;
}

export function costOfTurns(
  rows: readonly TurnUsageRow[],
  offered: readonly PricedModel[],
): number | undefined {
  return costOfShares(rows.flatMap(usageSharesOf), offered);
}

export function usageOfTotals(
  totals: UsageTotals,
  offered: readonly PricedModel[],
): AgentUsage | undefined {
  if (totals.whole.turns === 0) return undefined;
  const costUsd = costOfShares(totals.shares, offered);

  return {
    inputTokens: totals.whole.inputTokens,
    outputTokens: totals.whole.outputTokens,
    cachedInputTokens: totals.whole.cachedInputTokens,
    ...(costUsd === undefined ? undefined : { costUsd: Number(costUsd.toFixed(USD_DECIMALS)) }),
  };
}
