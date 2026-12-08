import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { TRANSCRIPT_WINDOW } from "@repo/features/transcript-window";
import {
  type EntityPool,
  type HeldRows,
  type RowCollection,
  type RowKind,
  rowOf,
} from "@repo/sync";
import { and, createLiveQueryCollection, eq } from "@tanstack/db";
import { Effect, Option, Schema, Scope, Semaphore } from "effect";
import { OWN_TRANSCRIPT } from "./app-state.js";
import { SWITCHED_STORED } from "./sync-switches.js";

const TURNS_KEPT = 200;

const TRANSCRIPTS_KEPT = 40;

export type PooledTurn = Omit<AgentTranscriptMessage, "seq"> & {
  readonly seq: number;
  readonly agentId: string;
  readonly call: string;
};

export const TURN: RowKind<PooledTurn, never> = {
  key: (turn) => turn.id,
  stored: SWITCHED_STORED.TURN,
  indexed: [{ field: (turn) => turn.agentId, after: ["call", "seq"] }],
  drawn: () => undefined,
};

export interface TurnsKey {
  readonly agentId: string;
  readonly callId: string | undefined;
}

const transcriptSchema = Schema.Struct({ agentId: Schema.String, call: Schema.String });

type Transcript = typeof transcriptSchema.Type;

const turnMarksSchema = Schema.Struct({ opened: Schema.Array(transcriptSchema) });

type TurnMarks = typeof turnMarksSchema.Type;

const NO_MARKS: TurnMarks = { opened: [] };

const decodeMarks = Schema.decodeUnknownOption(turnMarksSchema);

const KEPT_TURNS = { name: "turns", kind: SWITCHED_STORED.TURN.name } as const;

export interface TurnsPool {
  readonly landed: (
    key: TurnsKey,
    messages: readonly AgentTranscriptMessage[],
  ) => Effect.Effect<void>;
  readonly refused: (key: TurnsKey) => Effect.Effect<void>;
  readonly forget: Effect.Effect<void>;
}

interface Stood {
  readonly collection: RowCollection<PooledTurn, string>;
  readonly rows: HeldRows<PooledTurn>;
  marks: TurnMarks;
}

function transcriptOf(key: TurnsKey): Transcript {
  return { agentId: key.agentId, call: key.callId ?? OWN_TRANSCRIPT };
}

function sameTranscript(one: Transcript, other: Transcript): boolean {
  return one.agentId === other.agentId && one.call === other.call;
}

function heldOf(
  collection: RowCollection<PooledTurn, string>,
  transcript: Transcript | undefined,
): Effect.Effect<readonly PooledTurn[]> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createLiveQueryCollection({
            query: (q) =>
              transcript === undefined
                ? q.from({ turn: collection })
                : q
                    .from({ turn: collection })
                    .where(({ turn }) =>
                      and(eq(turn.agentId, transcript.agentId), eq(turn.call, transcript.call)),
                    ),
            startSync: true,
            gcTime: 0,
          }),
        ),
        (made) => Effect.promise(() => made.cleanup()),
      );

      yield* Effect.promise(() => query.preload());

      return query.toArray.map((row) => rowOf<PooledTurn, object>(row));
    }),
  );
}

function pooledOf(
  transcript: Transcript,
  messages: readonly AgentTranscriptMessage[],
): readonly PooledTurn[] {
  return messages.flatMap(({ seq, ...message }) =>
    seq === undefined ? [] : [{ ...message, seq, ...transcript }],
  );
}

function goneOf(held: readonly PooledTurn[], window: readonly PooledTurn[]): readonly string[] {
  const answered = new Set(window.map((turn) => turn.id));
  const whole = window.length < TRANSCRIPT_WINDOW;
  const floor = whole ? Number.NEGATIVE_INFINITY : Math.min(...window.map((turn) => turn.seq));
  const joins = whole || held.some((turn) => answered.has(turn.id));
  const left = held.filter((turn) => joins && !answered.has(turn.id) && turn.seq < floor);

  const kept = [...window, ...left]
    .toSorted((one, other) => other.seq - one.seq)
    .slice(0, TURNS_KEPT);

  const stays = new Set(kept.map((turn) => turn.id));

  return held.flatMap((turn) => (stays.has(turn.id) ? [] : [turn.id]));
}

interface Opened {
  readonly marks: TurnMarks;
  readonly out: readonly Transcript[];
}

function openedFirst(marks: TurnMarks, transcript: Transcript): Opened {
  const opened = [transcript, ...marks.opened.filter((each) => !sameTranscript(each, transcript))];

  return {
    marks: { opened: opened.slice(0, TRANSCRIPTS_KEPT) },
    out: opened.slice(TRANSCRIPTS_KEPT),
  };
}

export function turnsPool(pool: EntityPool): Effect.Effect<TurnsPool, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    let stood: Stood | undefined;

    const standing = Effect.gen(function* () {
      const collection = yield* pool.collection(TURN);

      if (stood?.collection === collection) return stood;

      const rows = yield* Scope.provide(scope)(
        pool.stand(TURN, {
          redraw: () => Effect.void,
          confirmation: () => undefined,
          kept: KEPT_TURNS,
          owns: true,
        }),
      );

      const marks = decodeMarks(rows.stored);
      stood = { collection, rows, marks: Option.getOrElse(marks, () => NO_MARKS) };

      if (Option.isNone(marks)) {
        const gone = (yield* heldOf(collection, undefined)).map((turn) => turn.id);

        if (gone.length > 0) yield* rows.answer([], { gone, cursor: NO_MARKS });
      }

      return stood;
    });

    const landed: TurnsPool["landed"] = (key, messages) =>
      turns.withPermits(1)(
        Effect.gen(function* () {
          const held = yield* standing;
          const transcript = transcriptOf(key);
          const window = pooledOf(transcript, messages);
          const kept = yield* heldOf(held.collection, transcript);
          const { marks, out } = openedFirst(held.marks, transcript);

          const outGone = yield* Effect.forEach(out, (each) =>
            Effect.map(heldOf(held.collection, each), (rows) => rows.map((turn) => turn.id)),
          );

          held.marks = marks;
          yield* held.rows.answer(window, {
            gone: [...goneOf(kept, window), ...outGone.flat()],
            cursor: held.marks,
          });
        }),
      );

    const refused: TurnsPool["refused"] = (key) =>
      turns.withPermits(1)(
        Effect.gen(function* () {
          const held = yield* standing;
          const transcript = transcriptOf(key);
          const gone = (yield* heldOf(held.collection, transcript)).map((turn) => turn.id);
          held.marks = {
            opened: held.marks.opened.filter((each) => !sameTranscript(each, transcript)),
          };

          yield* held.rows.answer([], { gone, cursor: held.marks });
        }),
      );

    const forget = turns.withPermits(1)(
      Effect.gen(function* () {
        const held = yield* standing;
        const gone = (yield* heldOf(held.collection, undefined)).map((turn) => turn.id);
        held.marks = NO_MARKS;

        yield* held.rows.answer([], { gone, cursor: held.marks });
      }),
    );

    return { landed, refused, forget };
  });
}
