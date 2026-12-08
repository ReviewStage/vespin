import { applyMessagesPage, movedLater } from "@repo/features/agent-wire";
import { Effect, type Scope, Stream, SubscriptionRef } from "effect";
import type { AppTranscript } from "./app-state.js";
import { withNewestPage } from "./kept-log.js";
import { LIVE_STATE } from "./live-follow.js";
import {
  type HeldTranscript,
  heldUnanswered,
  letGo,
  logOf,
  type TranscriptState,
} from "./transcript-follow.js";
import type { KeptTranscript } from "./turns-pool.js";

function reachedStart(laid: AppTranscript | undefined, oldest: number): boolean {
  return laid !== undefined && laid.before === undefined && laid.messages[0]?.seq === oldest;
}

function keptLaid(held: HeldTranscript, kept: KeptTranscript): Effect.Effect<void> {
  if (!kept.landed) return Effect.void;
  const word = kept.head === undefined ? undefined : { word: { ...kept.head, caughtUp: true } };
  const oldest = kept.messages[0]?.seq;

  if (oldest === undefined) return held.answered({ messages: [], pages: 1, ...word });
  const laid = held.rows();
  const stood = laid === undefined ? undefined : logOf(laid);

  const page = reachedStart(laid, oldest)
    ? { rows: kept.messages }
    : { rows: kept.messages, before: String(oldest) };

  const log = withNewestPage(stood, page, {
    apply: applyMessagesPage,
    dropsNewer: true,
    drawsGaps: false,
    moved: movedLater,
  });

  return held.answered({
    messages: log.rows,
    pages: 1,
    ...(log.before === undefined ? undefined : { before: log.before }),
    ...(log.starts === undefined ? undefined : { starts: log.starts }),
    ...(log.gaps === undefined ? undefined : { gaps: log.gaps }),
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
