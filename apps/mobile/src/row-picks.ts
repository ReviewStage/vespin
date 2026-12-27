import { PRODUCT_OPENED_FROM, type ProductOpenedFrom } from "@repo/features/analytics";

const KEPT_PICKS = 16;

export interface Pick {
  readonly at: number;
  readonly from: ProductOpenedFrom;
}

const LED_WITHIN_MS = 10_000;

const picks: Pick[] = [];

let lastOpenAt = Number.NEGATIVE_INFINITY;

export function notePick(from: ProductOpenedFrom = PRODUCT_OPENED_FROM.ROW): void {
  picks.push({ at: performance.now(), from });

  if (picks.length > KEPT_PICKS) picks.splice(0, picks.length - KEPT_PICKS);
}

export function picksBetween(from: number, to: number): readonly Pick[] {
  return picks.filter(({ at }) => at > from && at <= to);
}

export function noteOpen(at: number): void {
  lastOpenAt = Math.max(lastOpenAt, at);
}

export function picksLeadFrom(renderedAt: number): number {
  return Math.max(lastOpenAt, renderedAt - LED_WITHIN_MS);
}
