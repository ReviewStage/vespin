import type { FailureFacts } from "@repo/features/failure-facts";
import { LIVE_MODE, type LiveMode } from "@repo/features/live-read";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type Answered,
  type EntityPool,
  ephemeral,
  type FieldChange,
  type HeldRows,
  NOT_KEPT,
  type RowKind,
} from "@repo/sync";
import { Effect, type Schema } from "effect";
import { drawnAtEdges, type HeldAnswers } from "./live-collection.js";
import {
  confirmWrite,
  followTakingRows,
  LIVE_GONE,
  restarting,
  type SealedRead,
  type SyncStanding,
  syncIdOf,
  type TxWait,
} from "./live-follow.js";

/**
 * live-read-follow.ts -- one live read the windows hold, followed over the service's held poll into the sync engine's pool by its rows' keys, and told whole as its rows and every write standing over them draw.
 *
 * Each row of the read's one part is a row of the pool (`@repo/sync`), by
 * the key its part declares, so a write drawn over it (a removal, a forget)
 * shows at once and stands until the read carries its transaction, and no
 * answer from before it puts the row back. What the slice holds is drawn
 * from the rows as the pool shows them, beside what the first answer
 * carried that no row does, at the host's own instant, and again at the
 * instant the read says the clock alone next moves what it drew (`edge`,
 * `drawnAtEdges`). Nothing is told before the read first answers, since a
 * write drawn on no rows shows nothing.
 *
 * A read in `LIVE_MODE.DELTA` is followed by sync id: first asked whole,
 * naming the id to read past next, then past it, each answer past an id
 * taking only the rows it carries and letting go the keys it names gone,
 * every other row standing, and a whole one taking every key it holds.
 *
 * A read the service did not answer is told unanswered, with what failed
 * beneath it where the call said, and asked for again
 * after `LIVE_RESTART`, as a follow that stops is. One refused for good
 * (`endsFollow`) lets go of what it held, its kept copy among it, and ends
 * (`HeldAnswers.refused`); one refused because the
 * session is no longer the account the follow started for ends unsaid, and
 * the next sign-in follows it again.
 */

/** A read the service did not answer, as the client and the gate tell it, with what failed beneath it where the call said. */
export interface LiveReadUnanswered {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

/** One live read as `followLiveRead` follows it. */
export interface LiveReadFollow<Part extends string, Row extends object, Answer, Drawn> {
  /** The read sealed, its rows inline at the poll address where it polls, held past `after` where it names one, or past `sync` where it names a sync id, whole where that is `""`; signed out (`LIVE_SIGNED_OUT`) where the session is not the account it is followed for. */
  readonly seal: (
    poll: boolean,
    after?: string,
    sync?: string,
  ) => Effect.Effect<Answer | LiveReadUnanswered>;
  /** The read as declared (`READ`): every part's rows, and its mode, which says whether it is followed by sync id. */
  readonly declared: {
    readonly rows: Schema.Decoder<{ readonly [Name in Part]: readonly Row[] }>;
    readonly mode: LiveMode;
  };
  /** The part whose rows stand in the pool. */
  readonly part: Part;
  readonly pool: EntityPool;
  /** The kind the part's rows stand as in the pool, keyed by the key the part declares. */
  readonly kind: RowKind<Row, FieldChange<Row>>;
  /** Whether a refusal ends the follow for good, told unanswered; a signed-out one always ends it, unsaid. */
  readonly endsFollow: (failure: string) => boolean;
  /** What the slice holds of the rows as the pool draws them at `now`, beside what the first answer carried. */
  readonly draw: (rows: readonly Row[], first: Answer, now: number) => Drawn;
  /** The instant after `now` the clock alone next moves what `draw` drew of the rows, where it does; none where only a write does. */
  readonly edge?: (rows: readonly Row[], now: number) => number | undefined;
  /** Whether a row another follow's write made is one this read holds; none where the read adopts none. */
  readonly adopts?: (row: Row) => boolean;
}

/** How an answer stands for the pool: past a sync id, the keys it lets go, every other row it held standing; whole otherwise; read at the sync id it names, where it names one. */
function answeredAt(standing: SyncStanding | undefined): Answered | undefined {
  if (standing === undefined) return undefined;
  const at = syncIdOf(standing);
  const read = at === undefined ? {} : { at };

  return standing.past === undefined ? read : { ...read, gone: standing.gone };
}

/** Follows `read` until let go, each change told through `answers`. */
export function followLiveRead<
  Part extends string,
  Row extends object,
  Answer extends SealedRead<Part>,
  Drawn,
>(
  read: LiveReadFollow<Part, Row, Answer, Drawn>,
  answers: HeldAnswers<Drawn>,
): Effect.Effect<void> {
  const ends = (failure: string) => failure === LIVE_SIGNED_OUT.failure || read.endsFollow(failure);
  // Note that a read followed by sync id is first asked whole with the id to read past next, so its every poll after reads only past it.
  const firstSync = read.declared.mode === LIVE_MODE.DELTA ? "" : undefined;

  const attempt = Effect.scoped(
    Effect.gen(function* () {
      const first = yield* read.seal(false, undefined, firstSync);

      if ("failure" in first) {
        if (first.failure === LIVE_SIGNED_OUT.failure) return false;

        // Note that a read refused for good, such as a workspace the account left, lets go of what it held, the device's kept copy among it, so it is never drawn again.
        if (read.endsFollow(first.failure)) {
          answers.refused(first.cause);

          return false;
        }

        answers.unanswered(first.cause);

        return true;
      }

      let wait: TxWait | undefined;
      let answered = false;
      /** Why a poll ended the follow for good, the first such failure kept with what failed beneath it, so one the account no longer reaches is told refused, as a first read refused for good is. */
      let endedBy: LiveReadUnanswered | undefined;

      const drawn: Effect.Effect<void> = yield* drawnAtEdges((now) => {
        if (!answered) return undefined;
        const rows = held.rows();
        answers.answered(read.draw(rows, first, now), () => read.draw(held.synced(), first, now));

        return read.edge?.(rows, now);
      });

      const held: HeldRows<Row> = yield* read.pool.stand(read.kind, {
        kept: ephemeral(NOT_KEPT.HOLDER),
        redraw: () => drawn,
        confirmation: () => {
          const handed = wait;

          return handed === undefined ? undefined : (txid) => confirmWrite(handed, txid);
        },
        ...(read.adopts !== undefined && { adopts: read.adopts }),
      });

      const gone = yield* followTakingRows(
        {
          poll: (after, _cursor, sync) =>
            Effect.map(read.seal(true, after, sync), (sealed) => {
              if (!("failure" in sealed)) return sealed;
              const ended = ends(sealed.failure);

              if (ended && endedBy === undefined) endedBy = sealed;

              return { failure: sealed.failure, gone: ended };
            }),
          onTxWait: (handed) => {
            wait = handed;
          },
        },
        first,
        read.declared.rows,
        (rows, standing) =>
          Effect.andThen(
            held.answer(rows[read.part], answeredAt(standing)),
            Effect.suspend(() => {
              answered = true;

              return drawn;
            }),
          ),
      ).pipe(
        Effect.as(false),
        Effect.catch((broken) => Effect.succeed(broken.reason === LIVE_GONE)),
      );

      if (!gone) return true;

      // Note that a read a poll finds refused for good lets go of what it held, its kept copy among it, as one refused on its first read does, so it is never drawn on.
      if (endedBy !== undefined && endedBy.failure !== LIVE_SIGNED_OUT.failure) {
        answers.refused(endedBy.cause);
      }

      return false;
    }),
  );

  return restarting(attempt);
}
