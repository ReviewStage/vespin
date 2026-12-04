interface SparedMarkFit {
  readonly width: number | undefined;
  readonly dropped: boolean;
}

export interface RowFit {
  readonly name: number;
  readonly room: number;
  readonly marks: readonly SparedMarkFit[];
}

const ROUNDING = 1;

const TAKE_BACK_SLACK = 8;

export function sparedMarksDropped(fit: RowFit): number {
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
