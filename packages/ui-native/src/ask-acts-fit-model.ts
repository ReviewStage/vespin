export const ASK_ACTS_LAYOUT = {
  LINE: "line",
  ROWS: "rows",
} as const;

export type AskActsLayout = (typeof ASK_ACTS_LAYOUT)[keyof typeof ASK_ACTS_LAYOUT];

export interface AskActsFit {
  readonly line: number | undefined;
  readonly room: number | undefined;
}

const ROUNDING = 1;

export function askActsLayout(fit: AskActsFit): AskActsLayout {
  if (fit.line === undefined || fit.room === undefined) return ASK_ACTS_LAYOUT.ROWS;

  return fit.line <= fit.room + ROUNDING ? ASK_ACTS_LAYOUT.LINE : ASK_ACTS_LAYOUT.ROWS;
}

export function roomMoved(measured: number, room: number): boolean {
  return Math.abs(measured - room) > ROUNDING;
}
