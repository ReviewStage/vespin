import { agentPayerParts, PAYER_MARK } from "./agent-payer-model.js";
import type { AgentContext, AgentUsage } from "./agent-wire.js";
import { modelLabel, providerOf } from "./model-label.js";
import type { ModelProvider } from "./models-wire.js";
import { formatCompact, formatUsd } from "./number-format.js";

export const USAGE_WORDS = {
  USAGE: "Usage & Cost",
  COST: "Estimated API cost",
} as const;

export function contextShare(context: AgentContext): number {
  return context.inputTokens / context.windowTokens;
}

export function contextPercent(context: AgentContext): number {
  return Math.round(contextShare(context) * 100);
}

export function contextFullLine(context: AgentContext): string {
  return `Context ${contextPercent(context)}% full`;
}

export function contextTotalLine(context: AgentContext): string {
  return `${formatCompact(context.inputTokens)} / ${formatCompact(context.windowTokens)} tokens`;
}

type UsageShare = NonNullable<AgentUsage["shares"]>[number];

export interface ModelCost {
  readonly key: string;
  readonly model: string;
  readonly provider: ModelProvider | undefined;
  readonly payer: string | undefined;
  readonly onApiKey: boolean;
  readonly tokens: string;
  readonly cost: string | undefined;
}

export interface AgentCost {
  readonly total: string;
  readonly models: readonly ModelCost[];
}

const NO_PRICE = "—";

const UNKNOWN_MODEL = "Unknown model";

interface ModelShare extends Omit<ModelCost, "tokens" | "cost"> {
  readonly tokenCount: number;
  readonly costUsd: number | undefined;
}

function modelShare({ model, payer, inputTokens, outputTokens, costUsd }: UsageShare): ModelShare {
  const provider = model === undefined ? undefined : providerOf(model);
  const paid = agentPayerParts(payer, provider);
  const name = model === undefined ? UNKNOWN_MODEL : modelLabel(model);

  return {
    key: `${name} ${payer ?? ""}`,
    model: name,
    provider,
    payer: paid?.words,
    onApiKey: paid?.mark === PAYER_MARK.KEY,
    tokenCount: inputTokens + outputTokens,
    costUsd,
  };
}

function modelShares(shares: readonly UsageShare[]): readonly ModelShare[] {
  const rows = new Map<string, ModelShare>();

  for (const share of shares.map(modelShare)) {
    const row = rows.get(share.key);

    rows.set(
      share.key,
      row === undefined
        ? share
        : {
            ...row,
            tokenCount: row.tokenCount + share.tokenCount,
            costUsd:
              row.costUsd === undefined || share.costUsd === undefined
                ? undefined
                : row.costUsd + share.costUsd,
          },
    );
  }

  return [...rows.values()].toSorted((a, b) => (b.costUsd ?? -1) - (a.costUsd ?? -1));
}

function priceWords(costUsd: number | undefined): string {
  return costUsd === undefined ? NO_PRICE : formatUsd(costUsd);
}

export function agentCost(usage: AgentUsage | undefined): AgentCost | undefined {
  if (usage === undefined) return undefined;
  const { costUsd, costPartial = false, shares = [] } = usage;

  if (!costPartial && (costUsd === undefined || costUsd === 0)) return undefined;
  const rows = modelShares(shares);

  return {
    total: `${costPartial && costUsd !== undefined ? "At least " : ""}${priceWords(costUsd)}`,
    models: rows.map(({ tokenCount, costUsd: spent, ...row }) => ({
      ...row,
      tokens: `${formatCompact(tokenCount)} tokens`,
      cost: rows.length === 1 ? undefined : priceWords(spent),
    })),
  };
}
