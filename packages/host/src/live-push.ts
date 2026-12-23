import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { Effect, Option, Result, Schema, Stream } from "effect";
import {
  firstRead,
  LiveBroken,
  type LiveFailure,
  liveRows,
  reportUndecoded,
  resealWait,
  type SealedRead,
  waitOrRegained,
} from "./live-follow.js";

export function pushedFailure(
  failed: { readonly failure: string; readonly cause?: FailureFacts },
  stands: boolean,
): LiveFailure {
  const { failure, cause } = failed;
  const signedOut = failure === LIVE_SIGNED_OUT.failure;

  if (signedOut && stands) return { failure: AGENT_CALL_FAILURE.UNANSWERED };
  const gone = signedOut || failure === AGENT_CALL_FAILURE.NOT_FOUND;

  return cause === undefined ? { failure, gone } : { failure, cause, gone };
}

export interface LivePushDependencies<Part extends string, Value> {
  readonly seal: (poll: boolean, after?: string) => Effect.Effect<SealedRead<Part> | LiveFailure>;
  readonly rows: Schema.Decoder<unknown>;
  readonly decode: (
    rows: Readonly<Record<Part, readonly unknown[]>>,
    delta: boolean,
  ) => Option.Option<Value>;
  readonly publish: (value: Value | undefined, cause?: FailureFacts) => Effect.Effect<void>;
}

export function pushLive<Part extends string, Value>(
  dependencies: LivePushDependencies<Part, Value>,
): Effect.Effect<void> {
  const decodeRows = Schema.decodeUnknownResult(dependencies.rows);
  let fruitless = 0;

  const undecoded = (carried: Readonly<Record<Part, readonly unknown[]>>) =>
    Result.match(decodeRows(carried), {
      onFailure: (error) => reportUndecoded(dependencies.rows, carried, error),
      onSuccess: () => Effect.void,
    });

  const attempt = Effect.gen(function* () {
    const sealed = yield* firstRead(dependencies.seal(false));

    if ("failure" in sealed) {
      yield* dependencies.publish(undefined, sealed.cause);

      if (sealed.gone === true) return false;
      fruitless += 1;
      yield* waitOrRegained(resealWait(fruitless));

      return true;
    }

    let published = false;

    const rows = liveRows({ poll: (after) => dependencies.seal(true, after) }, sealed);

    yield* Stream.runForEach(rows, (read) =>
      Option.match(dependencies.decode(read.rows, read.delta), {
        onNone: () =>
          Effect.andThen(
            undecoded(read.rows),
            Effect.fail(new LiveBroken({ reason: "a row did not decode" })),
          ),
        onSome: (value) => {
          published = true;

          return dependencies.publish(value);
        },
      }),
    ).pipe(Effect.catch(() => Effect.void));
    fruitless = published ? 0 : fruitless + 1;
    yield* waitOrRegained(resealWait(fruitless));

    return true;
  });

  return Effect.asVoid(Effect.repeat(attempt, { while: (again) => again }));
}
