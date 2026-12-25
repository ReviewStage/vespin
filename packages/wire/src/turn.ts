export const TURN_ORIGIN = {
  TYPED: "typed",
  SPOKEN: "spoken",
  TRANSCRIPT_CHANGE: "transcript_change",
  CHILD: "child",
  CHILD_COMPLETION: "child_completion",
} as const;

export type TurnOrigin = (typeof TURN_ORIGIN)[keyof typeof TURN_ORIGIN];

export const TURN_STATUS = {
  QUEUED: "queued",
  RUNNING: "running",
  PAUSED: "paused",
  SETTLED: "settled",
  CANCELED: "cancelled",
  FAILED: "failed",
} as const;

export type TurnStatus = (typeof TURN_STATUS)[keyof typeof TURN_STATUS];

export const TURN_OPEN = [TURN_STATUS.QUEUED, TURN_STATUS.RUNNING] as const;

export type TurnOpenStatus = (typeof TURN_OPEN)[number];

export const TURN_UNFINISHED = [...TURN_OPEN, TURN_STATUS.PAUSED] as const;

export const TURN_TERMINAL = [
  TURN_STATUS.SETTLED,
  TURN_STATUS.CANCELED,
  TURN_STATUS.FAILED,
] as const;

export type TurnTerminalStatus = (typeof TURN_TERMINAL)[number];
