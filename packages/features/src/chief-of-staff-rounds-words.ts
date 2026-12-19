import { ROUNDS_MODE, type RoundsMode } from "./chief-of-staff-rounds.js";
import { dueText, sameDay } from "./time-format.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export const ROUNDS_WORDS = {
  LABEL: "Rounds",
  LINE: "When it looks over your work on its own, weekdays 8 AM to 7 PM.",
  PAUSE: "Pause until tomorrow",
  RESUME: "Resume",
  SAVING: "Saving",
  READING: "Loading your rounds",
  READ_FAILED: "Couldn't load your rounds.",
  PAUSED_TOMORROW: "Paused until tomorrow",
  WRITE_FAILED: "Your rounds were not changed.",
} as const;

export const ROUNDS_MODE_WORD = {
  [ROUNDS_MODE.OFF]: "Off",
  [ROUNDS_MODE.MORNINGS]: "Mornings only",
  [ROUNDS_MODE.DYNAMIC]: "Dynamic",
} as const satisfies Record<RoundsMode, string>;

export const ROUNDS_MODES_SHOWN: readonly RoundsMode[] = [
  ROUNDS_MODE.OFF,
  ROUNDS_MODE.MORNINGS,
  ROUNDS_MODE.DYNAMIC,
];

export interface RoundsStanding {
  readonly mode: RoundsMode;
  readonly nextRoundAt?: number | null | undefined;
  readonly pausedUntil?: number | null | undefined;
}

export function roundsPausedLine(pausedUntil: number, now: number): string {
  return sameDay(pausedUntil, now + DAY_MS)
    ? ROUNDS_WORDS.PAUSED_TOMORROW
    : `Paused until ${dueText(pausedUntil, now)}`;
}

export function roundsHeadLine(standing: RoundsStanding, now: number): string | undefined {
  if (standing.mode === ROUNDS_MODE.OFF) return undefined;

  const pausedUntil = standing.pausedUntil ?? undefined;

  if (pausedUntil !== undefined && pausedUntil > now) return roundsPausedLine(pausedUntil, now);
  const next = standing.nextRoundAt ?? undefined;

  return next === undefined ? undefined : `Next round ${dueText(next, now)}`;
}
