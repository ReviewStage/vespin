import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { Effect, Option, Stream } from "effect";
import {
  LiveBroken,
  type LiveFailure,
  liveRows,
  resealWait,
  type SealedRead,
  waitOrRegained,
} from "./live-follow.js";

/**
 * live-push.ts -- a read followed over the service's held poll for the windows that draw it, each change published for the host to push to them.
 *
 * The read is fetched from the service and followed (`live-follow.ts`); the
 * rows are decoded where they arrive, and the value they stand for is
 * published each time they move. A read the service did not answer is
 * published as a failure and asked for again, and a follow that stops for
 * good is read again, each after a wait that doubles from `FOLLOW_RESEAL`'s
 * first to its longest while each read again publishes nothing, so a read
 * that keeps failing, or whose rows never decode, is not read whole every
 * two seconds for as long as it is held; a wait ends at once where the
 * service answers again (`waitOrRegained`). A read the service refused
 * for good, one naming nothing the account reaches, is published as a
 * failure and ends there, so a read held of a plan or an agent the reader
 * cannot reach is not asked again for as long as it is held. Only the value
 * is published. It hands no wait for a write's transaction, since a value is
 * published after its answer's transactions are carried on; a read a write
 * confirms on is followed by `followTakingRows`.
 */

/**
 * A read the service did not answer, as a follow `pushLive` drives reads it,
 * with what failed beneath it: gone where the read names nothing the account
 * reaches, or its session signed out. A refusal of the session as signed out
 * while the account the follow reads for still `stands` is a read the
 * service did not answer, asked again after the follow's rest, as the
 * transcript's is (`transcript-follow.ts`'s `polledAnswer`). Note that a
 * read's 401 renews the token once, and a renewal that did not land, such as
 * one held back while iOS brings the app back to the foreground, would
 * otherwise end the read for good with the account still signed in, so it
 * stood failed until Try again; a sign-out or another account clears
 * `stands`, and the refusal then ends it as before.
 */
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
  /** The read with its rows inline at the poll address, held past `after` where it names one. */
  readonly seal: (poll: boolean, after?: string) => Effect.Effect<SealedRead<Part> | LiveFailure>;
  /** The value a delivery's rows stand for, none where they do not decode. */
  readonly decode: (rows: Readonly<Record<Part, readonly unknown[]>>) => Option.Option<Value>;
  /** Takes the value as it now stands each time it moves, or that it could not be followed, with what failed beneath where the service did not answer and the client said why. */
  readonly publish: (value: Value | undefined, cause?: FailureFacts) => Effect.Effect<void>;
}

/** The read followed until interrupted, each change published, or until the service refuses it for good. */
export function pushLive<Part extends string, Value>(
  dependencies: LivePushDependencies<Part, Value>,
): Effect.Effect<void> {
  // Note that a read that published counts the next wait from the first again.
  let fruitless = 0;

  // Each attempt answers whether the read is to be sealed again.
  const attempt = Effect.gen(function* () {
    const sealed = yield* dependencies.seal(false);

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
      Option.match(dependencies.decode(read), {
        onNone: () => Effect.fail(new LiveBroken({ reason: "a row did not decode" })),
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
