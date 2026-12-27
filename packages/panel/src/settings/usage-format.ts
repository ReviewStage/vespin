import { BILLING_TOKEN_SOURCE, type BillingTokenSource } from "@repo/features/billing-wire";
import { catalogIdOf, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { formatCompact, formatUsd } from "@repo/features/number-format";

export const MICRO_USD_PER_USD = 1_000_000;

export const MINUTES_PER_HOUR = 60;

export const SOURCE_LABEL = {
  [BILLING_TOKEN_SOURCE.INTERACTIVE]: "Interactive",
  [BILLING_TOKEN_SOURCE.MANAGER]: "Managers",
  [BILLING_TOKEN_SOURCE.AUTOMATION]: "Automations",
} as const satisfies Record<BillingTokenSource, string>;

const UNKNOWN_PRICE = "—";

const HOURS = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

const COMPACT_HOURS_FROM = 1_000;

const MIN_SHOWN_HOURS = 0.05;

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

export function formatHours(hours: number): string {
  if (hours === 0) return "0 h";

  if (hours > 0 && hours < MIN_SHOWN_HOURS) return "<0.1 h";

  return `${HOURS.format(hours)} h`;
}

export function formatSandboxHours(minutes: number | undefined): string {
  if (minutes === undefined) return UNKNOWN_PRICE;

  return formatHours(minutes / MINUTES_PER_HOUR);
}

export function formatHoursTick(hours: number): string {
  if (hours === 0) return "0 h";

  if (hours > 0 && hours < MIN_SHOWN_HOURS) return "<0.1 h";

  if (hours >= COMPACT_HOURS_FROM) return `${formatCompact(hours)} h`;

  return `${HOURS.format(hours)} h`;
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

export function matchesProvider(
  model: string | null,
  provider: ModelProvider | undefined,
): boolean {
  if (provider === undefined) return true;

  return model !== null && providerOf(catalogIdOf(model)) === provider;
}
