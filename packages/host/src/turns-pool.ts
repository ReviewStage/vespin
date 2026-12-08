import { AGENT_CURSOR_START, type AgentTranscriptMessage } from "@repo/features/agent-wire";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  keptWindowMessages,
  TRANSCRIPT_WINDOW,
  transcriptWindowPartRowSchema,
  transcriptWindowRowSchema,
} from "@repo/features/transcript-window";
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
import {
  cursorOf,
  firstRead,
  followTakingRows,
  LIVE_GONE,
  type LiveFailure,
  pastOf,
  restarting,
  type SealedRead,
} from "./live-follow.js";
import { gapAdded, gapsCovered, type MessageGap, newestGap } from "./message-marks.js";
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

interface TurnsKey {
  readonly agentId: string;
  readonly callId: string | undefined;
}

const gapSchema = Schema.Struct({ below: Schema.Number, above: Schema.Number });

const openedSchema = Schema.Struct({
  ...transcriptSchema.fields,
  cursor: Schema.optionalKey(Schema.String),
  gaps: Schema.optionalKey(Schema.Array(gapSchema)),
});

type Opened = typeof openedSchema.Type;

const turnMarksSchema = Schema.Struct({ opened: Schema.Array(openedSchema) });

type TurnMarks = typeof turnMarksSchema.Type;

const NO_MARKS: TurnMarks = { opened: [] };

const decodeMarks = Schema.decodeUnknownOption(turnMarksSchema);

const KEPT_TURNS = { name: "turns", kind: SWITCHED_STORED.TURN.name } as const;

const windowRowsSchema = Schema.Struct({
  window: Schema.Array(transcriptWindowRowSchema),
  windowParts: Schema.Array(transcriptWindowPartRowSchema),
});

type WindowRows = typeof windowRowsSchema.Type;

export type TurnsAnswer = SealedRead<string>;

export interface TurnsSeal {
  readonly key: TurnsKey;
  readonly poll: boolean;
  readonly after: string | undefined;
  readonly cursor: string;
}

export interface TurnsPoolDependencies {
  readonly pool: EntityPool;
  readonly on: () => boolean;
  readonly seal: (asked: TurnsSeal) => Effect.Effect<TurnsAnswer | LiveFailure>;
}

export interface TurnsPool {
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

interface Landed {
  readonly rows: WindowRows;
  readonly past: boolean;
  readonly next: string | undefined;
}

interface Landing {
  readonly gone: readonly string[];
  readonly gaps: readonly MessageGap[];
}

function transcriptOf(key: TurnsKey): Transcript {
  return { agentId: key.agentId, call: key.callId ?? OWN_TRANSCRIPT };
}

function sameTranscript(one: Transcript, other: Transcript): boolean {
  return one.agentId === other.agentId && one.call === other.call;
}

function openedOf(marks: TurnMarks, transcript: Transcript): Opened | undefined {
  return marks.opened.find((each) => sameTranscript(each, transcript));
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

function highestBelow(held: readonly PooledTurn[], floor: number): number | undefined {
  const below = held.flatMap((turn) => (turn.seq < floor ? [turn.seq] : []));

  return below.length === 0 ? undefined : Math.max(...below);
}

function landingOf(
  held: readonly PooledTurn[],
  gaps: readonly MessageGap[],
  answered: readonly PooledTurn[],
  window: number,
  past: boolean,
): Landing {
  const carried = new Set(answered.map((turn) => turn.id));
  const whole = !past && window < TRANSCRIPT_WINDOW;

  if (whole) {
    return { gone: held.flatMap((turn) => (carried.has(turn.id) ? [] : [turn.id])), gaps: [] };
  }

  if (answered.length === 0) return { gone: [], gaps };
  const floor = Math.min(...answered.map((turn) => turn.seq));

  const gone = past
    ? []
    : held.flatMap((turn) => (turn.seq >= floor && !carried.has(turn.id) ? [turn.id] : []));

  const covered = gapsCovered(gaps, floor, Number.POSITIVE_INFINITY);
  const below = highestBelow(held, floor);
  const joined = held.some((turn) => turn.seq >= floor);

  return {
    gone,
    gaps: joined || below === undefined ? covered : gapAdded(covered, { below, above: floor }),
  };
}

function cappedOf(
  held: readonly PooledTurn[],
  answered: readonly PooledTurn[],
  landing: Landing,
): Landing {
  const carried = new Set(answered.map((turn) => turn.id));
  const gone = new Set(landing.gone);
  const left = held.filter((turn) => !carried.has(turn.id) && !gone.has(turn.id));

  const kept = [...answered, ...left]
    .toSorted((one, other) => other.seq - one.seq)
    .slice(0, TURNS_KEPT);

  const stays = new Set(kept.map((turn) => turn.id));
  const lowest = Math.min(...kept.map((turn) => turn.seq));

  return {
    gone: [...gone, ...left.flatMap((turn) => (stays.has(turn.id) ? [] : [turn.id]))],
    gaps: landing.gaps.filter((gap) => gap.above > lowest),
  };
}

interface Reopened {
  readonly marks: TurnMarks;
  readonly out: readonly Transcript[];
}

function openedFirst(marks: TurnMarks, opened: Opened): Reopened {
  const all = [opened, ...marks.opened.filter((each) => !sameTranscript(each, opened))];

  return {
    marks: { opened: all.slice(0, TRANSCRIPTS_KEPT) },
    out: all.slice(TRANSCRIPTS_KEPT),
  };
}

function aboveGap(rows: readonly PooledTurn[], opened: Opened | undefined): readonly PooledTurn[] {
  const gap = newestGap(opened?.gaps ?? []);

  return gap === undefined ? rows : rows.filter((turn) => turn.seq >= gap.above);
}

function withoutCounts({ url, queries }: TurnsAnswer): TurnsAnswer {
  const { messages: _counts, ...parts } = queries;

  return { url, queries: parts };
}

function guarded(kept: Effect.Effect<void>): Effect.Effect<void> {
  return Effect.catchCause(kept, (cause) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.failCause(cause)
      : Effect.logWarning("Kept turns could not be written", Cause.squash(cause)),
  );
}

export function turnsPool(
  dependencies: TurnsPoolDependencies,
): Effect.Effect<TurnsPool, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool } = dependencies;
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

    const landed = (transcript: Transcript, { rows, past, next }: Landed) =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;
            const messages = keptWindowMessages()(rows.window, rows.windowParts);
            const answered = pooledOf(transcript, messages);
            const kept = yield* heldOf(held.collection, transcript);
            const was = openedOf(held.marks, transcript);

            const landing = cappedOf(
              kept,
              answered,
              landingOf(kept, was?.gaps ?? [], answered, rows.window.length, past),
            );

            const whole = messages.length === rows.window.length;
            const cursor = whole ? next : was?.cursor;

            const { marks, out } = openedFirst(held.marks, {
              ...transcript,
              ...(cursor === undefined ? undefined : { cursor }),
              ...(landing.gaps.length === 0 ? undefined : { gaps: landing.gaps }),
            });

            const outGone = yield* Effect.forEach(out, (each) =>
              Effect.map(heldOf(held.collection, each), (gone) => gone.map((turn) => turn.id)),
            );

            held.marks = marks;
            yield* held.rows.answer(answered, {
              gone: [...landing.gone, ...outGone.flat()],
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

    const attempt = (key: TurnsKey) =>
      Effect.gen(function* () {
        const transcript = transcriptOf(key);
        const held = yield* standing;
        let gone = false;

        const sealed = (poll: boolean, after: string | undefined, cursor: string) =>
          Effect.map(dependencies.seal({ key, poll, after, cursor }), (answer) => {
            gone = "failure" in answer && answer.gone === true;

            return "failure" in answer ? answer : withoutCounts(answer);
          });

        const first = yield* firstRead(
          sealed(false, undefined, openedOf(held.marks, transcript)?.cursor ?? AGENT_CURSOR_START),
        );

        if ("failure" in first) {
          if (gone) return yield* Effect.as(forgetAgent(key.agentId), false);

          return first.failure !== LIVE_SIGNED_OUT.failure;
        }

        return yield* followTakingRows(
          {
            poll: (after, cursor) => sealed(true, after, cursor ?? AGENT_CURSOR_START),
          },
          first,
          windowRowsSchema,
          (rows, _standing, read) =>
            landed(transcript, { rows, past: pastOf(read), next: cursorOf(read) }),
        ).pipe(
          Effect.as(true),
          Effect.catch((broken) =>
            broken.reason !== LIVE_GONE
              ? Effect.succeed(true)
              : gone
                ? Effect.as(forgetAgent(key.agentId), false)
                : Effect.succeed(false),
          ),
        );
      });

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
          const held = yield* standing;
          const { collection } = held;
          const transcript = { agentId, call: OWN_TRANSCRIPT };

          if (dependencies.on()) {
            yield* Effect.forkScoped(restarting(attempt({ agentId, callId: undefined })));
          }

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

            answered(
              aboveGap(
                query.toArray.map((row) => rowOf<PooledTurn, object>(row)),
                openedOf(held.marks, transcript),
              ),
            );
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

    return { forgetAgent, drawn, forget };
  });
}
