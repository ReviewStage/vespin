import type { TurnUsageRow } from "@repo/database/models/agent-store";
import {
  type UsageShare,
  type UsageTotals,
  usageSharesOf,
} from "@repo/database/models/conversation-usage";
import type { AgentUsage } from "@repo/features/agent-wire";
import { type OfferedModel, tokensCostUsd } from "../../providers/model-catalog.js";

const USD_DECIMALS = 6;

function costOfShares(
  shares: readonly UsageShare[],
  offered: readonly OfferedModel[],
): number | undefined {
  let costUsd = 0;

  for (const share of shares) {
    const pricing = offered.find((model) => model.id === share.model)?.pricing;

    if (pricing === undefined) return undefined;
    costUsd += tokensCostUsd(pricing, share);
  }

  return costUsd;
}

export function costOfTurns(
  rows: readonly TurnUsageRow[],
  offered: readonly OfferedModel[],
): number | undefined {
  return costOfShares(rows.flatMap(usageSharesOf), offered);
}

export function usageOfTotals(
  totals: UsageTotals,
  offered: readonly OfferedModel[],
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

export function usageOfTurns(
  rows: readonly TurnUsageRow[],
  offered: readonly OfferedModel[],
): AgentUsage | undefined {
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedInputTokens = 0;

  for (const row of rows) {
    inputTokens += row.usage.inputTokens;
    outputTokens += row.usage.outputTokens;
    cachedInputTokens += row.usage.cachedInputTokens;
  }

  return usageOfTotals(
    {
      whole: { turns: rows.length, inputTokens, outputTokens, cachedInputTokens },
      shares: rows.flatMap(usageSharesOf),
    },
    offered,
  );
}
