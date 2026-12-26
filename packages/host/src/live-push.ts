import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { FailureFacts } from "@repo/features/failure-facts";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { Effect, Option, type Schema, Stream } from "effect";
import {
  firstRead,
  LiveBroken,
  type LiveFailure,
  liveAnswers,
  reportingDecoder,
  resealWait,
  type SealedRead,
  waitOrRegained,
} from "./live-follow.js";
import type { LiveReadUnanswered } from "./live-read-follow.js";

function pushedFailure(failed: LiveReadUnanswered, stands: boolean): LiveFailure {
  const { failure, cause } = failed;
  const signedOut = failure === LIVE_SIGNED_OUT.failure;

  if (signedOut && stands) return { failure: AGENT_CALL_FAILURE.UNANSWERED };
  const gone = signedOut || failure === AGENT_CALL_FAILURE.NOT_FOUND;

  return cause === undefined ? { failure, gone } : { failure, cause, gone };
}

export function sealedOrGone<Part extends string>(
  sealed: SealedRead<Part> | LiveReadUnanswered,
  stands: boolean,
): SealedRead<Part> | LiveFailure {
  return "failure" in sealed ? pushedFailure(sealed, stands) : sealed;
}

interface LiveAccount {
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
}

export const signedOutGone = (): Effect.Effect<LiveFailure> =>
  Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true });

function unanswered<Answer extends object>(
  sealed: Answer,
): sealed is Extract<Answer, LiveReadUnanswered> {
  return "failure" in sealed;
}

export function accountSeal<Answer extends object>(
  account: LiveAccount,
  seal: (userId: string, poll: boolean, after?: string) => Effect.Effect<Answer>,
): (poll: boolean, after?: string) => Effect.Effect<Answer | LiveFailure> {
  const userId = account.accountId();
  const stands = () => account.gate() && account.accountId() === userId;

  return (poll, after) =>
    account.gate() && userId !== undefined
      ? Effect.map(seal(userId, poll, after), (sealed) =>
          unanswered(sealed) ? pushedFailure(sealed, stands()) : sealed,
        )
      : signedOutGone();
}

export function olderRefused(failure: string) {
  return {
    failure:
      failure === AGENT_CALL_FAILURE.NOT_FOUND
        ? AGENT_CALL_FAILURE.NOT_FOUND
        : AGENT_CALL_FAILURE.UNANSWERED,
  };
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
  const reportRows = reportingDecoder(dependencies.rows);
  let fruitless = 0;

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

    const rows = liveAnswers({ poll: (after) => dependencies.seal(true, after) }, sealed);

    yield* Stream.runForEach(rows, (read) =>
      Effect.andThen(
        reportRows(read.rows),
        Option.match(dependencies.decode(read.rows, read.delta), {
          onNone: () => Effect.fail(new LiveBroken({ reason: "a row did not decode" })),
          onSome: (value) => {
            published = true;

            return dependencies.publish(value);
          },
        }),
      ),
    ).pipe(Effect.catch(() => Effect.void));
    fruitless = published ? 0 : fruitless + 1;
    yield* waitOrRegained(resealWait(fruitless));

    return true;
  });

  return Effect.asVoid(Effect.repeat(attempt, { while: (again) => again }));
}
