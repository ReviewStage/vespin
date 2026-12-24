import { causeKind } from "@repo/runtime/effect";
import { Viewer } from "@repo/wire";
import { Cause, Clock, Context, type Duration, Effect } from "effect";
import { SqlClient } from "effect/sql";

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
  readonly consume: (deliveryCount: number, viewer: Viewer) => Effect.Effect<unknown, unknown, R>;
  readonly delay: Duration.Duration;
  readonly until: number;
  readonly again: Duration.Duration;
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
    const viewer = Viewer.cases.System.make({ job });
    yield* Effect.sleep(delay);

    for (let deliveryCount = 1; ; deliveryCount += 1) {
      const failed = yield* consume(deliveryCount, viewer).pipe(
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
      yield* Effect.sleep(again);

      if ((yield* Clock.currentTimeMillis) >= until) return;
    }
  }).pipe(outsideTransaction, Effect.forkDetach, Effect.asVoid);
