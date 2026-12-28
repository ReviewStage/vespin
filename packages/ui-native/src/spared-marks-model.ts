export interface SparedMark {
  readonly width: number;
  readonly drops: number;
  readonly end: boolean;
}

export interface SparedGaps {
  readonly beforeEnd: number;
  readonly withinEnd: number;
  readonly bare: number;
  readonly endInset: number;
}

export interface SparedFit {
  readonly least: number;
  readonly dropped: number;
}

const DROPS_NONE = 0;

export function sparedShows(drops: number, dropped: number): boolean {
  return drops === DROPS_NONE || drops > dropped;
}

function widthAt(marks: readonly SparedMark[], gaps: SparedGaps, dropped: number): number {
  const shown = marks.filter(({ drops }) => sparedShows(drops, dropped));
  const total = shown.reduce((sum, { width }) => sum + width, 0);
  const ends = shown.filter(({ end }) => end).length;

  return ends === 0
    ? total + gaps.bare
    : total + gaps.beforeEnd + gaps.withinEnd * (ends - 1) + gaps.endInset;
}

export function sparedFit(marks: readonly SparedMark[], gaps: SparedGaps, room: number): SparedFit {
  const levels = [...new Set([DROPS_NONE, ...marks.map(({ drops }) => drops)])].sort(
    (a, b) => a - b,
  );

  const most = levels.at(-1) ?? DROPS_NONE;

  return {
    least: widthAt(marks, gaps, most),
    dropped: levels.find((level) => widthAt(marks, gaps, level) <= room) ?? most,
  };
}
