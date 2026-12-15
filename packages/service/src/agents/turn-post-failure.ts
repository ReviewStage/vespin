import { PermanentError, RetryableError } from "@repo/durable-agent";
import { causeKind, failureKind } from "@repo/runtime/effect";
import { Effect } from "effect";

export type TurnPostFailure = RetryableError | PermanentError;

export const retryablePost =
  (what: string) =>
  <E>(failure: E): RetryableError =>
    new RetryableError(`${what}: ${failureKind(failure)}`);

export const turnPostFailureOf =
  (what: string) =>
  <E>(failure: E | TurnPostFailure): TurnPostFailure =>
    failure instanceof RetryableError || failure instanceof PermanentError
      ? failure
      : retryablePost(what)(failure);

export const releasedUnlessPosted =
  <E2, R2>(what: string, release: Effect.Effect<void, E2, R2>) =>
  <A, R>(work: Effect.Effect<A, TurnPostFailure, R>): Effect.Effect<A, TurnPostFailure, R | R2> =>
    work.pipe(
      Effect.tapError((failure) =>
        failure instanceof RetryableError
          ? release.pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning(`${what}: its claim was not released`, {
                  failure: causeKind(cause),
                }),
              ),
            )
          : Effect.void,
      ),
    );
