import { runAsSystem } from "@repo/database/core/scoped-db";
import { causeKind } from "@repo/runtime/effect";
import { Cause, Clock, Context, type Duration, Effect } from "effect";
import { SqlClient } from "effect/sql";
import { type FailedAgain, failedAgainAfter } from "./queue-consumer.js";

export const outsideTransaction = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(SqlClient.SqlClient, (client) =>
    Effect.updateContext(
      effect,
      (context: Context.Context<R>) =>
        // SAFETY: a query reads the open transaction as an optional service, so no effect requires it.
        Context.omit(client.transactionService)(context) as Context.Context<R>,
    ),
  );

interface InProcessDelivery<R> {
  readonly job: string;
  readonly consume: (deliveryCount: number) => Effect.Effect<unknown, unknown, R>;
  readonly delay: Duration.Duration;
  readonly until: number;
  readonly again: FailedAgain;
  readonly label: string;
}

export const deliveredInProcess = <R>({
  job,
  consume,
  delay,
  until,
  again,
  label,
}: InProcessDelivery<R>) =>
  Effect.gen(function* () {
    yield* Effect.sleep(delay);

    for (let deliveryCount = 1; ; deliveryCount += 1) {
      const failed = yield* consume(deliveryCount).pipe(
        Effect.as(false),
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.failCause(cause)
            : Effect.as(
                Effect.logWarning(`${label} will be delivered again: ${causeKind(cause)}`),
                true,
              ),
        ),
      );

      if (!failed) return;
      yield* Effect.sleep(failedAgainAfter(again, deliveryCount));

      if ((yield* Clock.currentTimeMillis) >= until) return;
    }
  }).pipe(runAsSystem(job), outsideTransaction, Effect.forkDetach, Effect.asVoid);
