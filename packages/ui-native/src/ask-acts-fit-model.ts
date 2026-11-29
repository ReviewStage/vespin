// ask-acts-fit-model.ts -- whether an ask's presses stand side by side on one line or as rows, as SwiftUI's ViewThatFits picks the first that fits.

/** How an ask's presses stand: side by side on one line, or as rows one under the other. */
export const ASK_ACTS_LAYOUT = {
  LINE: "line",
  ROWS: "rows",
} as const;

export type AskActsLayout = (typeof ASK_ACTS_LAYOUT)[keyof typeof ASK_ACTS_LAYOUT];

/** What the presses measured: their whole width side by side, each uncut, and the width they have, each none before it has been drawn. */
export interface AskActsFit {
  readonly line: number | undefined;
  readonly room: number | undefined;
}

/** How far past its room a line may run and still stand, in points, since measured widths round. */
const ROUNDING = 1;

/**
 * How the presses stand: on one line only where their whole width fits the
 * room, so no press is ever squeezed until its words break a letter to a
 * line, and as rows otherwise, at every text size; rows too before either
 * width is measured, since rows never squeeze.
 */
export function askActsLayout(fit: AskActsFit): AskActsLayout {
  if (fit.line === undefined || fit.room === undefined) return ASK_ACTS_LAYOUT.ROWS;

  return fit.line <= fit.room + ROUNDING ? ASK_ACTS_LAYOUT.LINE : ASK_ACTS_LAYOUT.ROWS;
}
