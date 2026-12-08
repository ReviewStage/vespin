import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { TRANSCRIPT_WINDOW } from "@repo/features/transcript-window";
import {
  type EntityPool,
  type HeldRows,
  type RowCollection,
  type RowKind,
  rowOf,
} from "@repo/sync";
import { and, createLiveQueryCollection, eq, type Ref } from "@tanstack/db";
import { Cause, Deferred, Effect, Exit, Option, Schema, Scope, Semaphore } from "effect";
import { OWN_TRANSCRIPT } from "./app-state.js";
import { SWITCHED_STORED } from "./sync-switches.js";

const TURNS_KEPT = 200;

const TRANSCRIPTS_KEPT = 40;

const TURNS_FIRST_DRAWN = 50;

export type PooledTurn = Omit<AgentTranscriptMessage, "seq"> & {
  readonly seq: number;
  readonly agentId: string;
  readonly call: string;
};

const transcriptSchema = Schema.Struct({ agentId: Schema.String, call: Schema.String });

type Transcript = typeof transcriptSchema.Type;

const WARMED: Transcript = { agentId: "", call: OWN_TRANSCRIPT };

function drawnQuery(
  collection: RowCollection<PooledTurn, string>,
  transcript: Transcript,
  shows: number,
) {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ turn: collection })
        .where(({ turn }) =>
          and(eq(turn.agentId, transcript.agentId), eq(turn.call, transcript.call)),
        )
        .orderBy(({ turn }) => turn.seq, "desc")
        .limit(shows),
    startSync: true,
    gcTime: 0,
  });
}

export const TURN: RowKind<PooledTurn, never> = {
  key: (turn) => turn.id,
  stored: SWITCHED_STORED.TURN,
  indexed: [{ field: (turn) => turn.agentId, after: ["call", "seq"] }],
  first: (rows) => drawnQuery(rows, WARMED, TURNS_FIRST_DRAWN),
  drawn: () => undefined,
};

export interface TurnsKey {
  readonly agentId: string;
  readonly callId: string | undefined;
}

const turnMarksSchema = Schema.Struct({ opened: Schema.Array(transcriptSchema) });

type TurnMarks = typeof turnMarksSchema.Type;

const NO_MARKS: TurnMarks = { opened: [] };

const decodeMarks = Schema.decodeUnknownOption(turnMarksSchema);

const KEPT_TURNS = { name: "turns", kind: SWITCHED_STORED.TURN.name } as const;

interface TurnsWindow {
  readonly messages: readonly AgentTranscriptMessage[];
  readonly answered: number;
}

export interface TurnsPool {
  readonly landed: (key: TurnsKey, window: TurnsWindow) => Effect.Effect<void>;
  readonly forgetAgent: (agentId: string) => Effect.Effect<void>;
  readonly drawn: (
    agentId: string,
    answered: (rows: readonly PooledTurn[]) => void,
    shows?: number,
  ) => Effect.Effect<void>;
  readonly forget: Effect.Effect<void>;
}

interface Stood {
  readonly collection: RowCollection<PooledTurn, string>;
  readonly rows: HeldRows<PooledTurn>;
  readonly holding: Scope.Closeable;
  marks: TurnMarks;
}

function transcriptOf(key: TurnsKey): Transcript {
  return { agentId: key.agentId, call: key.callId ?? OWN_TRANSCRIPT };
}

function sameTranscript(one: Transcript, other: Transcript): boolean {
  return one.agentId === other.agentId && one.call === other.call;
}

type TurnsOf = Transcript | { readonly agentId: string; readonly call?: undefined };

function chosen(turn: Ref<PooledTurn>, of: TurnsOf) {
  return of.call === undefined
    ? eq(turn.agentId, of.agentId)
    : and(eq(turn.agentId, of.agentId), eq(turn.call, of.call));
}

function heldOf(
  collection: RowCollection<PooledTurn, string>,
  of: TurnsOf | undefined,
): Effect.Effect<readonly PooledTurn[]> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createLiveQueryCollection({
            query: (q) =>
              of === undefined
                ? q.from({ turn: collection })
                : q.from({ turn: collection }).where(({ turn }) => chosen(turn, of)),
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

function guarded(kept: Effect.Effect<void>): Effect.Effect<void> {
  return Effect.catchCause(kept, (cause) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.failCause(cause)
      : Effect.logWarning("Kept turns could not be written", Cause.squash(cause)),
  );
}

export function turnsPool(pool: EntityPool): Effect.Effect<TurnsPool, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    const stands = yield* Semaphore.make(1);
    let stood: Stood | undefined;

    const letGo = Effect.suspend(() => {
      const was = stood;
      stood = undefined;

      return was === undefined ? Effect.void : Scope.close(was.holding, Exit.void);
    });

    const standing = stands.withPermits(1)(
      Effect.uninterruptible(
        Effect.gen(function* () {
          const collection = yield* pool.collection(TURN);

          if (stood?.collection === collection) return stood;
          yield* letGo;
          const holding = yield* Scope.fork(scope);

          const rows = yield* Scope.provide(holding)(
            pool.stand(TURN, {
              redraw: () => Effect.void,
              confirmation: () => undefined,
              kept: KEPT_TURNS,
              owns: true,
            }),
          );

          const marks = decodeMarks(rows.stored);
          stood = { collection, rows, holding, marks: Option.getOrElse(marks, () => NO_MARKS) };

          if (Option.isNone(marks)) {
            const gone = (yield* heldOf(collection, undefined)).map((turn) => turn.id);

            if (gone.length > 0) yield* rows.answer([], { gone, cursor: NO_MARKS });
          }

          return stood;
        }),
      ),
    );

    const landed: TurnsPool["landed"] = (key, window) =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            if (window.messages.length !== window.answered) return;
            const held = yield* standing;
            const transcript = transcriptOf(key);
            const answered = pooledOf(transcript, window.messages);
            const kept = yield* heldOf(held.collection, transcript);
            const { marks, out } = openedFirst(held.marks, transcript);

            const outGone = yield* Effect.forEach(out, (each) =>
              Effect.map(heldOf(held.collection, each), (rows) => rows.map((turn) => turn.id)),
            );

            held.marks = marks;
            yield* held.rows.answer(answered, {
              gone: [...goneOf(kept, answered), ...outGone.flat()],
              cursor: held.marks,
            });
          }),
        ),
      );

    const forgetAgent: TurnsPool["forgetAgent"] = (agentId) =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;
            const gone = (yield* heldOf(held.collection, { agentId })).map((turn) => turn.id);
            held.marks = { opened: held.marks.opened.filter((each) => each.agentId !== agentId) };

            yield* held.rows.answer([], { gone, cursor: held.marks });
          }),
        ),
      );

    const forget = guarded(
      turns.withPermits(1)(
        Effect.gen(function* () {
          const held = yield* standing;
          const gone = (yield* heldOf(held.collection, undefined)).map((turn) => turn.id);
          held.marks = NO_MARKS;

          yield* held.rows.answer([], { gone, cursor: held.marks });
          yield* letGo;
        }),
      ),
    );

    const drawn: TurnsPool["drawn"] = (agentId, answered, shows) =>
      Effect.scoped(
        Effect.gen(function* () {
          const { collection } = yield* standing;
          const transcript = { agentId, call: OWN_TRANSCRIPT };

          const query = yield* Effect.acquireRelease(
            Effect.sync(() =>
              drawnQuery(collection, transcript, Math.min(shows ?? TURNS_FIRST_DRAWN, TURNS_KEPT)),
            ),
            (made) => Effect.promise(() => made.cleanup()),
          );

          const moved = yield* Deferred.make<void>();
          let read = false;

          const lay = () => {
            if (!read) return;

            if (pool.standing(TURN)?.collection !== collection) {
              Deferred.doneUnsafe(moved, Effect.void);

              return;
            }

            answered(query.toArray.map((row) => rowOf<PooledTurn, object>(row)));
          };

          yield* Effect.acquireRelease(
            Effect.sync(() => query.subscribeChanges(lay, { includeInitialState: false })),
            (subscription) => Effect.sync(() => subscription.unsubscribe()),
          );
          yield* Effect.acquireRelease(
            Effect.sync(() => pool.watch(lay)),
            (stop) => Effect.sync(stop),
          );
          yield* Effect.promise(() => query.preload());
          read = true;
          lay();
          yield* Effect.forkScoped(
            Effect.andThen(
              Effect.sleep(0),
              Effect.promise(async () => {
                await query.utils.setWindow({ offset: 0, limit: TURNS_KEPT });
              }),
            ),
          );
          yield* Deferred.await(moved);
        }),
      );

    return { landed, forgetAgent, drawn, forget };
  });
}
