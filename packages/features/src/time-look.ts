import {
  agoText,
  callHeading,
  clockOfDayText,
  dueText,
  momentText,
  provenanceText,
  scheduledText,
  sinceText,
  timeLeftText,
  untilText,
  workingTime,
} from "./time-format.js";

export const TIME_LOOK = {
  SINCE: "since",
  AGO: "ago",
  PROVENANCE: "provenance",
  DAY: "day",
  DUE: "due",
  UNTIL: "until",
  SCHEDULED: "scheduled",
  MOMENT: "moment",
  CLOCK: "clock",
  DURATION: "duration",
  LEFT: "left",
} as const;

export type TimeLook = (typeof TIME_LOOK)[keyof typeof TIME_LOOK];

const SECOND_LOOKS: readonly TimeLook[] = [TIME_LOOK.DURATION, TIME_LOOK.LEFT];

const HINTED_LOOKS: readonly TimeLook[] = [
  TIME_LOOK.SINCE,
  TIME_LOOK.AGO,
  TIME_LOOK.DAY,
  TIME_LOOK.CLOCK,
];

const SECOND_MS = 1_000;

function wordsOf(look: TimeLook, at: number, now: number): string {
  switch (look) {
    case TIME_LOOK.SINCE:
      return sinceText(at, now);
    case TIME_LOOK.AGO:
      return agoText(at, now);
    case TIME_LOOK.PROVENANCE:
      return provenanceText(at, now);
    case TIME_LOOK.DAY:
      return callHeading(at, now);
    case TIME_LOOK.DUE:
      return dueText(at, now);
    case TIME_LOOK.UNTIL:
      return untilText(at, now);
    case TIME_LOOK.SCHEDULED:
      return scheduledText(at, now);
    case TIME_LOOK.MOMENT:
      return momentText(at);
    case TIME_LOOK.CLOCK:
      return clockOfDayText(at);
    case TIME_LOOK.DURATION:
      return workingTime(now - at);
    case TIME_LOOK.LEFT:
      return timeLeftText(at - now);
  }
}

function durationDateTime(elapsedMs: number): string {
  return `PT${Math.floor(Math.max(0, elapsedMs) / SECOND_MS)}S`;
}

export function countsSeconds(look: TimeLook): boolean {
  return SECOND_LOOKS.includes(look);
}

export interface ShownTime {
  readonly words: string;
  readonly dateTime: string;
  readonly timer: boolean;
  readonly hint: string | undefined;
}

export function shownTime(
  at: number,
  now: number,
  look: TimeLook,
  hinted: boolean = HINTED_LOOKS.includes(look),
): ShownTime {
  const timer = countsSeconds(look);
  const span = look === TIME_LOOK.LEFT ? at - now : now - at;

  return {
    words: wordsOf(look, at, now),
    dateTime: timer ? durationDateTime(span) : new Date(at).toISOString(),
    timer,
    hint: hinted ? momentText(at) : undefined,
  };
}
