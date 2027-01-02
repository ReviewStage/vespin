import { Redis } from "@repo/database/core/redis";
import { failureKind } from "@repo/runtime/effect";
import { Clock, Data, Duration, Effect, Option } from "effect";
import { agentLogIds } from "./agent-log.js";
import { CODER } from "./bounds.js";

/** @public */
export class RunnerLeaseBusy extends Data.TaggedError("RunnerLeaseBusy") {}

export const agentRunnerLease = (agentId: string, hold: Duration.Duration) =>
  Effect.map(Redis, (redis) =>
    redis.lock({
      id: `agent-runner-lease:${agentId}`,
      lease: Duration.toMillis(hold),
      retry: { attempts: 1, delay: 0 },
    }),
  );

type RunnerLease = Effect.Success<ReturnType<typeof agentRunnerLease>>;

const acquiredWithin = (
  lease: RunnerLease,
  wait: Duration.Duration,
  restore: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const startedAt = yield* Clock.currentTimeMillis;

    while (!(yield* lease.acquire())) {
      const now = yield* Clock.currentTimeMillis;

      if (now - startedAt >= Duration.toMillis(wait)) {
        return yield* new RunnerLeaseBusy();
      }

      yield* restore(Effect.sleep(CODER.RUNNER_LEASE.POLL));
    }
  });

const released = (agentId: string, lease: RunnerLease) =>
  lease.release.pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a runner lease was not let go: ${failureKind(failure)}`).pipe(
        Effect.annotateLogs(agentLogIds({ id: agentId })),
      ),
    ),
  );

export const holdingRunner = <A, E, R>(
  agentId: string,
  body: Effect.Effect<A, E, R>,
  wait: Duration.Duration = CODER.RUNNER_LEASE.WAIT,
) =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const lease = yield* agentRunnerLease(agentId, CODER.RUNNER_LEASE.HOLD);

      yield* acquiredWithin(lease, wait, restore).pipe(Effect.withSpan("web/claimRunnerLease"));

      return yield* restore(body).pipe(Effect.ensuring(released(agentId, lease)));
    }),
  );

export const holdingRunnerIfFree = <A, E, R>(agentId: string, body: Effect.Effect<A, E, R>) =>
  Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const lease = yield* agentRunnerLease(agentId, CODER.RUNNER_LEASE.HOLD);

      if (!(yield* lease.acquire())) return Option.none<A>();

      return Option.some(yield* restore(body).pipe(Effect.ensuring(released(agentId, lease))));
    }),
  );
