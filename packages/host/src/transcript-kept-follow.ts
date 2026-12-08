import { Effect, type Scope, Stream, SubscriptionRef } from "effect";
import { LIVE_STATE } from "./live-follow.js";
import {
  type HeldTranscript,
  heldUnanswered,
  letGo,
  type TranscriptState,
} from "./transcript-follow.js";
import type { KeptTranscript } from "./turns-pool.js";

function keptLaid(held: HeldTranscript, kept: KeptTranscript): Effect.Effect<void> {
  if (kept.head === undefined) return Effect.void;

  return held.answered({
    messages: kept.messages,
    pages: 1,
    word: { ...kept.head, caughtUp: true },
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
