import { type FailureFacts, refusedFacts } from "@repo/features/failure-facts";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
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
  type FirstRead,
  firstRead,
  followTakingRows,
  LIVE_GONE,
  restarting,
  type SealedRead,
  type TxWait,
} from "./live-follow.js";

export interface LiveReadUnanswered {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

export interface LiveReadFollow<Part extends string, Row extends object, Answer, Drawn, Beside> {
  readonly seal: (poll: boolean, after?: string) => Effect.Effect<Answer | LiveReadUnanswered>;
  readonly rows: Schema.Decoder<{ readonly [Name in Part]: readonly Row[] }>;
  readonly part: Part;
  readonly pool: EntityPool;
  readonly kind: RowKind<Row, FieldChange<Row>>;
  readonly endsFollow: (failure: string) => boolean;
  readonly beside: (first: Answer) => Beside;
  readonly draw: (rows: readonly Row[], beside: Beside, now: number) => Drawn;
  readonly edge?: (rows: readonly Row[], now: number) => number | undefined;
  readonly adopts?: (row: Row) => boolean;
}

export function followLiveRead<
  Part extends string,
  Row extends object,
  Answer extends SealedRead<Part>,
  Drawn,
  Beside,
>(
  read: LiveReadFollow<Part, Row, Answer, Drawn, Beside>,
  answers: HeldAnswers<Drawn>,
): Effect.Effect<void> {
  const ends = (failure: string) => failure === LIVE_SIGNED_OUT.failure || read.endsFollow(failure);

  const attempt = Effect.scoped(
    Effect.gen(function* () {
      const first: FirstRead<Answer> | LiveReadUnanswered = yield* firstRead(read.seal(false));

      if ("failure" in first) {
        if (first.failure === LIVE_SIGNED_OUT.failure) return false;

        if (read.endsFollow(first.failure)) {
          answers.refused(refusedFacts(first.failure, first.cause));

          return false;
        }

        answers.unanswered(first.cause);

        return true;
      }

      let wait: TxWait | undefined;
      let answered = false;
      let endedBy: LiveReadUnanswered | undefined;
      const beside = read.beside(first.peek());

      const drawn: Effect.Effect<void> = yield* drawnAtEdges((now) => {
        if (!answered) return undefined;
        const rows = held.rows();
        answers.answered(read.draw(rows, beside, now), () => read.draw(held.synced(), beside, now));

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
          poll: (after) =>
            Effect.map(read.seal(true, after), (sealed) => {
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
        read.rows,
        (rows) =>
          Effect.andThen(
            held.answer(rows[read.part]),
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

      if (endedBy !== undefined && endedBy.failure !== LIVE_SIGNED_OUT.failure) {
        answers.refused(refusedFacts(endedBy.failure, endedBy.cause));
      }

      return false;
    }),
  );

  return restarting(attempt);
}
