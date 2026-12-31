import { Duration, Effect, Predicate, Random, Schedule } from "effect";
import type { SandboxService } from "./sandbox.js";
import type { SandboxError } from "./vocabulary.js";

const START_LIMIT_WAIT = {
  LONGEST_SECONDS: 3,
  UNTOLD_SECONDS: 1,
  JITTER_MILLIS: 500,
  RETRIES: 2,
} as const;

function shortWaitOf(failure: SandboxError): Duration.Duration | undefined {
  if (!Predicate.isTagged(failure, "SandboxUnavailable") || failure.rateLimited !== true) {
    return undefined;
  }

  const seconds = failure.retryAfterSeconds ?? START_LIMIT_WAIT.UNTOLD_SECONDS;

  return seconds <= START_LIMIT_WAIT.LONGEST_SECONDS ? Duration.seconds(seconds) : undefined;
}

const SHORT_WAITS = Schedule.recurs(START_LIMIT_WAIT.RETRIES).pipe(
  Schedule.setInputType<SandboxError>(),
  Schedule.addDelay(({ input }) =>
    Effect.map(Random.nextBetween(0, START_LIMIT_WAIT.JITTER_MILLIS), (jitter) =>
      Duration.sum(shortWaitOf(input) ?? Duration.zero, Duration.millis(jitter)),
    ),
  ),
);

const waited = <A>(start: Effect.Effect<A, SandboxError>): Effect.Effect<A, SandboxError> =>
  Effect.retry(start, {
    while: (failure) => shortWaitOf(failure) !== undefined,
    schedule: SHORT_WAITS,
  });

export function shortStartLimitsWaited(sandbox: SandboxService): SandboxService {
  return {
    ...sandbox,
    create: (ask) => waited(sandbox.create(ask)),
    getOrCreate: (ask) => waited(sandbox.getOrCreate(ask)),
    resume: (name) => waited(sandbox.resume(name)),
  };
}
