import { countText } from "./number-text.js";

interface Trend {
  recent: number;
  prior: number;
}

export const RATE_PLACES = 1;

export const PARTIAL_DAY_OPACITY = 0.45;

export const TREND_DIRECTION = {
  UP: "up",
  DOWN: "down",
  FLAT: "flat",
} as const;

export type TrendDirection = (typeof TREND_DIRECTION)[keyof typeof TREND_DIRECTION];

export function trendDirection(trend: Trend): TrendDirection {
  if (trend.recent > trend.prior) return TREND_DIRECTION.UP;

  if (trend.recent < trend.prior) return TREND_DIRECTION.DOWN;

  return TREND_DIRECTION.FLAT;
}

export function formatTrendMove(trend: Trend): string {
  const delta = trend.recent - trend.prior;

  if (delta === 0) return "flat";
  const sign = delta > 0 ? "+" : "−";

  if (trend.prior === 0) return `${sign}${countText(Math.abs(delta))}`;

  return `${sign}${(Math.abs(delta / trend.prior) * 100).toFixed(0)}%`;
}
