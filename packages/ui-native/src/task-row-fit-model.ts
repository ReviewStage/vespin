interface SparedMarkFit {
  readonly width: number | undefined;
  readonly dropped: boolean;
}

interface RowFit {
  readonly name: number;
  readonly room: number;
  readonly marks: readonly SparedMarkFit[];
}

const ROUNDING = 1;

const TAKE_BACK_SLACK = 8;

export const SPARED_MARK = {
  BADGE: "badge",
  AGENTS: "agents",
  SUB_TASKS: "subTasks",
} as const;

export type SparedMark = (typeof SPARED_MARK)[keyof typeof SPARED_MARK];

export const FIT_MEASURE = {
  NAME: "name",
  ROOM: "room",
  MARK: "mark",
} as const;

export type RowFitMeasure =
  | { readonly kind: typeof FIT_MEASURE.NAME; readonly width: number }
  | { readonly kind: typeof FIT_MEASURE.ROOM; readonly width: number }
  | { readonly kind: typeof FIT_MEASURE.MARK; readonly mark: SparedMark; readonly width: number };

export interface RowFitState {
  readonly id: string;
  readonly spared: readonly SparedMark[];
  readonly name: number | undefined;
  readonly room: number | undefined;
  readonly widths: ReadonlyMap<SparedMark, number>;
  readonly dropped: number;
}

function sparedMarksDropped(fit: RowFit): number {
  const cost = (mark: SparedMarkFit) => (mark.width ?? 0) + (mark.dropped ? TAKE_BACK_SLACK : 0);
  let room = fit.marks.reduce((left, mark) => (mark.dropped ? left - cost(mark) : left), fit.room);
  let dropped = 0;

  while (dropped < fit.marks.length && fit.name > room + ROUNDING) {
    const mark = fit.marks[dropped];

    room += mark === undefined ? 0 : cost(mark);
    dropped += 1;
  }

  return dropped;
}

function measuredWidth(fit: RowFitState, measure: RowFitMeasure): number | undefined {
  switch (measure.kind) {
    case FIT_MEASURE.NAME:
      return fit.name;
    case FIT_MEASURE.ROOM:
      return fit.room;
    case FIT_MEASURE.MARK:
      return fit.widths.get(measure.mark);
  }
}

function sameMarks(was: readonly SparedMark[], now: readonly SparedMark[]): boolean {
  return was.length === now.length && was.every((mark, at) => now[at] === mark);
}

function withMeasure(fit: RowFitState, measure: RowFitMeasure): RowFitState {
  switch (measure.kind) {
    case FIT_MEASURE.NAME:
      return { ...fit, name: measure.width };
    case FIT_MEASURE.ROOM:
      return { ...fit, room: measure.width };
    case FIT_MEASURE.MARK:
      return { ...fit, widths: new Map(fit.widths).set(measure.mark, measure.width) };
  }
}

export function rowFitOf(id: string): RowFitState {
  return { id, spared: [], name: undefined, room: undefined, widths: new Map(), dropped: 0 };
}

export function rowFitMeasured(
  was: RowFitState,
  id: string,
  spared: readonly SparedMark[],
  measure: RowFitMeasure,
): RowFitState {
  const base = was.id === id ? was : rowFitOf(id);

  if (measuredWidth(base, measure) === measure.width && sameMarks(base.spared, spared)) return base;
  const next = { ...withMeasure(base, measure), spared };

  if (next.name === undefined || next.room === undefined) return next;
  const badgeStands = spared.includes(SPARED_MARK.BADGE) && base.dropped === 0;

  const dropped = sparedMarksDropped({
    name: next.name,
    room: next.room - (badgeStands ? (next.widths.get(SPARED_MARK.BADGE) ?? 0) : 0),
    marks: spared.map((mark, at) => ({ width: next.widths.get(mark), dropped: at < base.dropped })),
  });

  return { ...next, dropped };
}
