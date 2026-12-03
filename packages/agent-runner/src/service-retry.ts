/**
 * service-retry.ts -- how the runner retries a call to the service: the backoff, and which answers are worth another try.
 */

import { Duration, Effect, Schedule } from "effect";

const RETRY = {
  FIRST: Duration.millis(250),
  LONGEST: Duration.seconds(30),
} as const;

const TRANSIENT_STATUS = new Set([408, 429]);

const SERVER_ERROR = 500;

export const HTTP_OK = 200;

export const SERVICE_BACKOFF = Schedule.exponential(RETRY.FIRST).pipe(
  Schedule.jittered,
  Schedule.modifyDelay(({ duration }) => Effect.succeed(Duration.min(duration, RETRY.LONGEST))),
);

/** Whether the service's answer is worth another try: a server error, a timeout, or a throttle. */
export function transientStatus(status: number): boolean {
  return status >= SERVER_ERROR || TRANSIENT_STATUS.has(status);
}
