import { formatCompact, formatUsd } from "@repo/features/number-format";

export const MICRO_USD_PER_USD = 1_000_000;

const UNKNOWN_PRICE = "—";

export function formatEstimatedUsd(microUsd: number | null | undefined): string {
  if (microUsd === null || microUsd === undefined) return UNKNOWN_PRICE;

  const formatted = formatUsd(microUsd / MICRO_USD_PER_USD);

  return formatted.startsWith("<") ? formatted : `~${formatted}`;
}

export function formatUsdTick(usd: number): string {
  if (usd === 0) return "$0";

  if (usd < 1) {
    const formatted = formatUsd(usd);

    return formatted.startsWith("<") ? formatted : `~${formatted}`;
  }

  return `~$${formatCompact(usd)}`;
}

export function sumListPriceMicroUsd(
  rows: readonly { readonly listPriceMicroUsd: number | null }[],
): number | null {
  if (rows.length === 0) return 0;

  let total = 0;
  let priced = false;

  for (const row of rows) {
    if (row.listPriceMicroUsd !== null) {
      total += row.listPriceMicroUsd;
      priced = true;
    }
  }

  return priced ? total : null;
}
