// row-picks.ts -- when the latest presses that open a page reached JavaScript, a list's row or an agent's dock capsule, and what each was on, which `open:drawn` counts beside the touches that led to an open; never which row or capsule.

import { PRODUCT_OPENED_FROM, type ProductOpenedFrom } from "@repo/features/analytics";

/** How many of the latest picks are kept, enough for a burst of taps on one row and no more. */
const KEPT_PICKS = 16;

/** A press that opens a page, as it reached JavaScript: when, on the performance clock, and what it was on. */
export interface Pick {
  readonly at: number;
  readonly from: ProductOpenedFrom;
}

/** The latest picks, oldest first. */
const picks: Pick[] = [];

/** Keeps the moment a press that opens a page reached JavaScript, a list's row's as `RowPickContext` is told of it unless `from` names another. */
export function notePick(from: ProductOpenedFrom = PRODUCT_OPENED_FROM.ROW): void {
  picks.push({ at: performance.now(), from });

  if (picks.length > KEPT_PICKS) picks.splice(0, picks.length - KEPT_PICKS);
}

/** The picks kept that reached JavaScript after `from` and by `to`, oldest first. */
export function picksBetween(from: number, to: number): readonly Pick[] {
  return picks.filter(({ at }) => at > from && at <= to);
}
