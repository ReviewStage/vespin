import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { Effect, type Scope, Stream, SubscriptionRef } from "effect";
import type { AppTranscript } from "./app-state.js";
import { LIVE_STATE } from "./live-follow.js";
import {
  type HeldTranscript,
  heldUnanswered,
  letGo,
  type TranscriptState,
} from "./transcript-follow.js";
import type { KeptTranscript } from "./turns-pool.js";

function olderThan(
  laid: AppTranscript | undefined,
  oldest: number,
): readonly AgentTranscriptMessage[] {
  return (
    laid?.messages.filter((message) => message.seq !== undefined && message.seq < oldest) ?? []
  );
}

function beforeOf(
  laid: AppTranscript | undefined,
  older: readonly AgentTranscriptMessage[],
  oldest: number,
): string | undefined {
  if (older.length > 0) return laid?.before;

  const reachedStart =
    laid !== undefined && laid.before === undefined && laid.messages[0]?.seq === oldest;

  return reachedStart ? undefined : String(oldest);
}

function keptLaid(held: HeldTranscript, kept: KeptTranscript): Effect.Effect<void> {
  if (!kept.landed) return Effect.void;
  const word = kept.head === undefined ? undefined : { word: { ...kept.head, caughtUp: true } };
  const oldest = kept.messages[0]?.seq;

  if (oldest === undefined) return held.answered({ messages: [], pages: 1, ...word });
  const laid = held.rows();
  const older = olderThan(laid, oldest);
  const before = beforeOf(laid, older, oldest);

  return held.answered({
    messages: [...older, ...kept.messages],
    pages: 1,
    ...(before === undefined ? undefined : { before }),
    ...word,
  });
}

export function followKeptTranscript(
  borrowed: Effect.Effect<SubscriptionRef.SubscriptionRef<TranscriptState>, never, Scope.Scope>,
  kept: Effect.Effect<KeptTranscript>,
  held: HeldTranscript,
): Effect.Effect<void> {
  return Effect.scoped(
    Effect.gen(function* () {
      yield* Effect.addFinalizer(() => letGo(held));
      const state = yield* borrowed;
      yield* Effect.flatMap(kept, (now) => keptLaid(held, now));

      yield* SubscriptionRef.changes(state).pipe(
        Stream.runForEach((now) => {
          if (now.kind === LIVE_STATE.BROKEN) return heldUnanswered(held, now.cause);

          if (now.kind !== LIVE_STATE.STANDING) return Effect.void;

          return Effect.flatMap(kept, (laid) => keptLaid(held, laid));
        }),
      );
    }),
  );
}
