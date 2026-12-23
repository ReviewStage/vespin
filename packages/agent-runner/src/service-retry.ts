import { Duration, Effect, Schedule } from "effect";

const RETRY = {
  FIRST: Duration.millis(250),
  LONGEST: Duration.seconds(30),
} as const;

export const STORE_RETRY = {
  times: 2,
  schedule: Schedule.exponential(Duration.seconds(1)),
} as const;

const TRANSIENT_STATUS = new Set([408, 429]);

const SERVER_ERROR = 500;

export const HTTP_OK = 200;

export const SERVICE_BACKOFF = Schedule.exponential(RETRY.FIRST).pipe(
  Schedule.jittered,
  Schedule.modifyDelay(({ duration }) => Effect.succeed(Duration.min(duration, RETRY.LONGEST))),
);

export const START_READ_RETRIES = 4;

export function transientStatus(status: number): boolean {
  return status >= SERVER_ERROR || TRANSIENT_STATUS.has(status);
}
