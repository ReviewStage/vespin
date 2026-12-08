import type { TurnUsageRow } from "@repo/database/models/agent-store";
import { type UsageShare, usageSharesOf } from "@repo/database/models/conversation-usage";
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

export function usageOfTurns(
  rows: readonly TurnUsageRow[],
  offered: readonly OfferedModel[],
): AgentUsage | undefined {
  if (rows.length === 0) return undefined;
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedInputTokens = 0;

  for (const row of rows) {
    inputTokens += row.usage.inputTokens;
    outputTokens += row.usage.outputTokens;
    cachedInputTokens += row.usage.cachedInputTokens;
  }

  const costUsd = costOfTurns(rows, offered);

  return {
    inputTokens,
    outputTokens,
    cachedInputTokens,
    ...(costUsd === undefined ? undefined : { costUsd: Number(costUsd.toFixed(USD_DECIMALS)) }),
  };
}
