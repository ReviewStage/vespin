import { MARK_SIZE } from "./tokens/space.js";

export const BREATH = {
  GRID: 3,
  FRAMES: 16,
  FRAME_MS: 100,
  LAG: 2,
  REST_INK: 0.3,
} as const;

export function breathInk(frame: number, column: number, row: number): number {
  const lagged = frame - (column + row) * BREATH.LAG;
  const step = ((lagged % BREATH.FRAMES) + BREATH.FRAMES) % BREATH.FRAMES;
  const phase = step / BREATH.FRAMES;

  return BREATH.REST_INK + (1 - BREATH.REST_INK) * (1 - Math.abs(1 - 2 * phase));
}

export interface BreathCell {
  readonly left: number;
  readonly top: number;
  readonly inks: readonly number[];
}

export const BREATH_FRAMES: readonly number[] = Array.from(
  { length: BREATH.FRAMES + 1 },
  (_, frame) => frame,
);

export const BREATH_CELLS: readonly BreathCell[] = Array.from(
  { length: BREATH.GRID * BREATH.GRID },
  (_, at) => {
    const column = at % BREATH.GRID;
    const row = Math.floor(at / BREATH.GRID);

    return {
      left: MARK_SIZE.WORKING.INSET + column * MARK_SIZE.WORKING.PITCH,
      top: MARK_SIZE.WORKING.INSET + row * MARK_SIZE.WORKING.PITCH,
      inks: BREATH_FRAMES.map((frame) => breathInk(frame, column, row)),
    };
  },
);

export function breathStep(share: number): number {
  return Math.floor(share * BREATH.FRAMES) / BREATH.FRAMES;
}
