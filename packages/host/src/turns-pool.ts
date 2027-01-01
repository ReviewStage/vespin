import {
  AGENT_TRANSCRIPT_READ,
  type TranscriptHead,
  transcriptHeadSchema,
} from "@repo/features/agent-transcript-live";
import {
  AGENT_CURSOR_START,
  type AgentOlderAnswer,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import type { FailureFacts } from "@repo/features/failure-facts";
import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  heldReplies,
  keptWindowMessages,
  TRANSCRIPT_WINDOW,
  type transcriptWindowPartRowSchema,
  type transcriptWindowRowSchema,
} from "@repo/features/transcript-window";
import {
  type EntityPool,
  type HeldRows,
  ROWS_IN_COLLECTION,
  type RowCollection,
  type RowKind,
  type RowWindow,
  readByField,
  rowOf,
} from "@repo/sync";
import { MESSAGE_ROLE, TURN_UNFINISHED } from "@repo/wire";
import { and, createLiveQueryCollection, eq, type Ref } from "@tanstack/db";
import {
  Cause,
  Deferred,
  Effect,
  Exit,
  Option,
  Queue,
  RcMap,
  Schema,
  Scope,
  Semaphore,
  SubscriptionRef,
} from "effect";
import { OWN_TRANSCRIPT } from "./app-state.js";
import { CHAT_KEPT_READ, DEVICE_STORED } from "./device-stored.js";
import {
  brokenBy,
  cursorOf,
  firstRead,
  followTakingRows,
  LIVE_GONE,
  LIVE_STATE,
  type LiveFailure,
  liveFailureFacts,
  ROW_UNDECODED,
  restarting,
  type SealedRead,
} from "./live-follow.js";
import { gapAdded, gapsCovered, type MessageGap, newestGap } from "./message-marks.js";
import { OLDER_PAGE, type OlderPage, PAGE_UNKEPT } from "./pool-rows.js";
import { preloadedRows, rowsNow, windowRows } from "./pooled-kept.js";
import { TranscriptKey, type TranscriptState, transcriptStood } from "./transcript-follow.js";

const TURNS_KEPT = 200;

const TRANSCRIPTS_KEPT = 40;

const TURNS_FIRST_DRAWN = 50;

const UNREAD_BELOW = 0;

const STREAMING_FRAME = "16 millis";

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

function newestTurns({ agentId, call }: Transcript, limit: number): RowWindow<keyof PooledTurn> {
  return { where: { agentId, call }, newest: { by: "seq", limit } };
}

function firstShown(shows: number | undefined): number {
  return Math.min(shows ?? TURNS_FIRST_DRAWN, TURNS_KEPT);
}

function newestOf(
  pool: EntityPool,
  collection: RowCollection<PooledTurn, string>,
  transcript: Transcript,
  shows: number,
): Effect.Effect<readonly PooledTurn[]> {
  return windowRows(pool, TURN, newestTurns(transcript, shows), () =>
    drawnQuery(collection, transcript, shows),
  );
}

export interface TranscriptHeadRow {
  readonly id: string;
  readonly head: TranscriptHead;
}

export const TRANSCRIPT_HEAD: RowKind<TranscriptHeadRow, never> = {
  key: (row) => row.id,
  stored: DEVICE_STORED.TRANSCRIPT_HEAD,
  byKeys: readByField<TranscriptHeadRow>("id"),
  indexed: [{ field: (row) => row.id }],
  drawn: () => undefined,
};

function headsOf(
  transcript: Transcript,
  head: TranscriptHead | undefined,
): readonly TranscriptHeadRow[] {
  return head === undefined || transcript.call !== OWN_TRANSCRIPT
    ? []
    : [{ id: transcript.agentId, head }];
}

export const TURN: RowKind<PooledTurn, never> = {
  key: (turn) => turn.id,
  stored: DEVICE_STORED.TURN,
  byKeys: readByField<PooledTurn>("id"),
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
  head: Schema.optionalKey(transcriptHeadSchema),
});

type Opened = typeof openedSchema.Type;

const turnMarksSchema = Schema.Struct({ opened: Schema.Array(openedSchema) });

type TurnMarks = typeof turnMarksSchema.Type;

const NO_MARKS: TurnMarks = { opened: [] };

const decodeMarks = Schema.decodeUnknownOption(turnMarksSchema);

const sameOpened = Schema.toEquivalence(openedSchema);

const sameHead = Schema.toEquivalence(transcriptHeadSchema);

const KEPT_TURNS = {
  name: CHAT_KEPT_READ.TURNS,
  kind: DEVICE_STORED.TURN.name,
  row: ROWS_IN_COLLECTION,
} as const;

const KEPT_HEADS = {
  name: CHAT_KEPT_READ.TRANSCRIPT_HEADS,
  kind: DEVICE_STORED.TRANSCRIPT_HEAD.name,
  row: ROWS_IN_COLLECTION,
} as const;

interface WindowRows {
  readonly window: readonly (typeof transcriptWindowRowSchema.Type)[];
  readonly windowParts: readonly (typeof transcriptWindowPartRowSchema.Type)[];
  readonly turns: readonly TurnsOfStatus[];
}

interface TurnsOfStatus {
  readonly status: string;
  readonly rows: number;
  readonly stopped: number;
  readonly changedAt: number;
}

interface Overlay {
  readonly rows: ReadonlyMap<string, PooledTurn>;
  readonly turns: readonly TurnsOfStatus[];
}

const NO_OVERLAY: Overlay = { rows: new Map(), turns: [] };

const UNFINISHED_STATUSES: ReadonlySet<string> = new Set(TURN_UNFINISHED);

export type TurnsAnswer = SealedRead<string> & { readonly head?: TranscriptHead };

export interface TurnsSeal {
  readonly key: TurnsKey;
  readonly poll: boolean;
  readonly after: string | undefined;
  readonly cursor: string;
  readonly held: string;
}

export interface TurnsPoolDependencies {
  readonly pool: EntityPool;
  readonly seal: (asked: TurnsSeal) => Effect.Effect<TurnsAnswer | LiveFailure>;
  readonly before: (key: TurnsKey, before: string) => Effect.Effect<AgentOlderAnswer | LiveFailure>;
}

export interface TurnsPool {
  readonly forgetAgent: (agentId: string) => Effect.Effect<void>;
  readonly drawn: (
    key: TurnsKey,
    answered: (rows: readonly PooledTurn[]) => void,
    shows?: number,
  ) => Effect.Effect<void>;
  readonly now: (key: TurnsKey, shows?: number) => Effect.Effect<readonly PooledTurn[] | undefined>;
  readonly older: (key: TurnsKey) => Effect.Effect<OlderPage>;
  readonly borrowed: (
    key: TranscriptKey,
  ) => Option.Option<
    Effect.Effect<SubscriptionRef.SubscriptionRef<TranscriptState>, never, Scope.Scope>
  >;
  readonly forget: Effect.Effect<void>;
  readonly headsStood: Effect.Effect<void>;
  readonly kept: (key: TurnsKey) => Effect.Effect<KeptTranscript>;
}

export interface KeptTranscript {
  readonly landed: boolean;
  readonly messages: readonly AgentTranscriptMessage[];
  readonly head: TranscriptHead | undefined;
}

const NOTHING_KEPT: KeptTranscript = { landed: false, messages: [], head: undefined };

interface Stood {
  readonly collection: RowCollection<PooledTurn, string>;
  readonly rows: HeldRows<PooledTurn>;
  readonly heads: HeldRows<TranscriptHeadRow>;
  readonly holding: Scope.Closeable;
  marks: TurnMarks;
}

interface Landed {
  readonly rows: WindowRows;
  readonly head: TranscriptHead | undefined;
  readonly past: boolean;
  readonly next: string | undefined;
}

interface Following {
  behind: boolean;
}

const PAGE = { ...OLDER_PAGE, STALE: "stale" } as const;

type Page = OlderPage | typeof PAGE.STALE;

interface Drawn {
  readonly transcript: Transcript;
  readonly paged: () => void;
  readonly heard: () => void;
}

interface Asked {
  readonly page: Page;
  readonly before: number | undefined;
}

const LANDED = { WHOLE: "whole", PARTIAL: "partial", STALE: "stale" } as const;

type LandedAs = (typeof LANDED)[keyof typeof LANDED];

interface Landing {
  readonly gone: readonly string[];
  readonly gaps: readonly MessageGap[];
}

interface Capped extends Landing {
  readonly rows: readonly PooledTurn[];
}

interface Listed {
  readonly id: string;
  readonly seq: number;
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

function keptHeadIds(
  collection: RowCollection<TranscriptHeadRow, string>,
): Effect.Effect<readonly string[]> {
  return Effect.map(
    preloadedRows(() =>
      createLiveQueryCollection({
        query: (q) => q.from({ head: collection }),
        startSync: true,
        gcTime: 0,
      }),
    ),
    (rows) => rows.map((row) => rowOf<TranscriptHeadRow, object>(row).id),
  );
}

function keptHeadOf(
  pool: EntityPool,
  collection: RowCollection<TranscriptHeadRow, string>,
  agentId: string,
): Effect.Effect<TranscriptHead | undefined> {
  return Effect.map(
    windowRows(pool, TRANSCRIPT_HEAD, { where: { id: agentId } }, () =>
      createLiveQueryCollection({
        query: (q) => q.from({ head: collection }).where(({ head }) => eq(head.id, agentId)),
        startSync: true,
        gcTime: 0,
      }),
    ),
    ([row]) => row?.head,
  );
}

function strayHeads(ids: readonly string[], marks: TurnMarks): readonly string[] {
  const owned = new Set(
    marks.opened.filter((each) => each.call === OWN_TRANSCRIPT).map((each) => each.agentId),
  );

  return ids.filter((id) => !owned.has(id));
}

function heldOf(
  collection: RowCollection<PooledTurn, string>,
  of: TurnsOf | undefined,
): Effect.Effect<readonly PooledTurn[]> {
  return Effect.map(
    preloadedRows(() =>
      createLiveQueryCollection({
        query: (q) =>
          of === undefined
            ? q.from({ turn: collection })
            : q.from({ turn: collection }).where(({ turn }) => chosen(turn, of)),
        startSync: true,
        gcTime: 0,
      }),
    ),
    (rows) => rows.map((row) => rowOf<PooledTurn, object>(row)),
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

function gapsUnder(
  held: readonly PooledTurn[],
  gaps: readonly MessageGap[],
  listed: readonly Listed[],
): readonly MessageGap[] {
  const lowest = lowestOf(held);

  return lowest !== undefined && listed.some((row) => row.seq < lowest)
    ? gapAdded(gaps, { below: UNREAD_BELOW, above: lowest })
    : gaps;
}

function landingOf(
  held: readonly PooledTurn[],
  kept: readonly MessageGap[],
  listed: readonly Listed[],
  past: boolean,
): Landing {
  const carried = new Set(listed.map((row) => row.id));
  const full = listed.length >= TRANSCRIPT_WINDOW;

  if (!past && !full) {
    return { gone: held.flatMap((turn) => (carried.has(turn.id) ? [] : [turn.id])), gaps: [] };
  }

  const gaps = past ? gapsUnder(held, kept, listed) : kept;

  if (!full) return { gone: [], gaps };
  const floor = Math.min(...listed.map((row) => row.seq));

  const gone = past
    ? []
    : held.flatMap((turn) => (turn.seq >= floor && !carried.has(turn.id) ? [turn.id] : []));

  const covered = past ? gaps : gapsCovered(gaps, floor, Number.POSITIVE_INFINITY);
  const unchecked = held.some((turn) => turn.seq < floor);

  return {
    gone,
    gaps: unchecked ? gapAdded(covered, { below: UNREAD_BELOW, above: floor }) : covered,
  };
}

function cappedOf(
  held: readonly PooledTurn[],
  answered: readonly PooledTurn[],
  landing: Landing,
  kept: number,
): Capped {
  const carried = new Set(answered.map((turn) => turn.id));
  const gone = new Set(landing.gone);
  const left = held.filter((turn) => !carried.has(turn.id) && !gone.has(turn.id));

  const newest = [...answered, ...left]
    .toSorted((one, other) => other.seq - one.seq)
    .slice(0, kept);

  const stays = new Set(newest.map((turn) => turn.id));
  const lowest = Math.min(...newest.map((turn) => turn.seq));

  return {
    rows: answered.filter((turn) => stays.has(turn.id)),
    gone: [
      ...gone,
      ...held.flatMap((turn) => (stays.has(turn.id) || gone.has(turn.id) ? [] : [turn.id])),
    ],
    gaps: landing.gaps.filter((gap) => gap.above > lowest),
  };
}

function pageLandingOf(
  held: readonly PooledTurn[],
  gaps: readonly MessageGap[],
  answered: readonly PooledTurn[],
  before: number,
  more: boolean,
): Landing {
  const carried = new Set(answered.map((turn) => turn.id));
  const floor = more && answered.length > 0 ? Math.min(...answered.map((turn) => turn.seq)) : 0;

  return {
    gone: held.flatMap((turn) =>
      turn.seq >= floor && turn.seq < before && !carried.has(turn.id) ? [turn.id] : [],
    ),
    gaps: gapsCovered(gaps, floor, before - 1),
  };
}

function withGaps(
  marks: TurnMarks,
  transcript: Transcript,
  gaps: readonly MessageGap[],
): TurnMarks {
  return {
    opened: marks.opened.map((each) => {
      if (!sameTranscript(each, transcript)) return each;
      const { gaps: _was, ...rest } = each;

      return gaps.length === 0 ? rest : { ...rest, gaps };
    }),
  };
}

function lowestOf(turns: readonly PooledTurn[]): number | undefined {
  return turns.length === 0 ? undefined : Math.min(...turns.map((turn) => turn.seq));
}

function pastCursorOf(read: TurnsAnswer): string | undefined {
  return Object.values(read.queries).find((query) => query.cursor?.past !== undefined)?.cursor
    ?.past;
}

function deltaOf(read: TurnsAnswer): boolean {
  const past = pastCursorOf(read);

  return past !== undefined && past !== AGENT_CURSOR_START;
}

interface Reopened {
  readonly marks: TurnMarks;
  readonly out: readonly Transcript[];
}

function openedFirst(
  marks: TurnMarks,
  opened: Opened,
  drawnNow: (transcript: Transcript) => boolean,
): Reopened {
  const all = [opened, ...marks.opened.filter((each) => !sameTranscript(each, opened))];

  const over = all.length - TRANSCRIPTS_KEPT;

  const out =
    over <= 0
      ? []
      : all
          .slice(1)
          .filter((each) => !drawnNow(each))
          .slice(-over);

  const leaving = new Set(out);

  return { marks: { opened: all.filter((each) => !leaving.has(each)) }, out };
}

function workerHeadOf(
  transcript: Transcript,
  head: TranscriptHead | undefined,
): { readonly head: TranscriptHead } | undefined {
  return head === undefined || transcript.call === OWN_TRANSCRIPT ? undefined : { head };
}

function aboveGap(rows: readonly PooledTurn[], opened: Opened | undefined): readonly PooledTurn[] {
  const gap = newestGap(opened?.gaps ?? []);

  return gap === undefined ? rows : rows.filter((turn) => turn.seq >= gap.above);
}

function withoutCounts({ url, queries, head }: TurnsAnswer): TurnsAnswer {
  const { messages: _counts, ...parts } = queries;

  return head === undefined ? { url, queries: parts } : { url, queries: parts, head };
}

function growing(row: typeof transcriptWindowRowSchema.Type): boolean {
  return (
    row.role !== MESSAGE_ROLE.USER &&
    row.finishedAt === null &&
    row.turnStatus !== null &&
    UNFINISHED_STATUSES.has(row.turnStatus)
  );
}

function turnAtWork(turns: WindowRows["turns"]): boolean {
  return turns.some((turn) => turn.rows > 0 && UNFINISHED_STATUSES.has(turn.status));
}

function sameTurns(one: readonly TurnsOfStatus[], other: readonly TurnsOfStatus[]): boolean {
  return (
    one.length === other.length &&
    one.every((turn) => {
      const then = other.find((each) => each.status === turn.status);

      return (
        then !== undefined &&
        turn.rows === then.rows &&
        turn.stopped === then.stopped &&
        turn.changedAt === then.changedAt
      );
    })
  );
}

interface Overlaid {
  readonly stored: readonly PooledTurn[];
  readonly overlay: Overlay;
  readonly writing: Overlay;
  readonly unwritten: Overlay;
}

function joined(overlay: Overlay, turns: readonly PooledTurn[], under: Overlay["turns"]): Overlay {
  return {
    rows: new Map([...overlay.rows, ...turns.map((turn) => [turn.id, turn] as const)]),
    turns: under,
  };
}

function overlaidOf(
  was: Overlay,
  rows: WindowRows,
  answered: readonly PooledTurn[],
  past: boolean,
): Overlaid {
  const grows = new Set(rows.window.filter(growing).map((row) => row.id));
  const overlaid = new Map(past ? was.rows : NO_OVERLAY.rows);

  for (const turn of answered) {
    if (grows.has(turn.id)) overlaid.set(turn.id, turn);
    else overlaid.delete(turn.id);
  }

  const settled = answered.filter((turn) => !grows.has(turn.id));
  const moved = was.rows.size > 0 && !sameTurns(was.turns, rows.turns);

  const flushed = !turnAtWork(rows.turns) || moved;
  const stored = flushed ? [...settled, ...overlaid.values()] : settled;

  const overlay =
    flushed || overlaid.size === 0 ? NO_OVERLAY : { rows: overlaid, turns: rows.turns };

  return {
    stored,
    overlay,
    writing: joined(
      overlay,
      stored.filter((turn) => was.rows.has(turn.id)),
      rows.turns,
    ),
    unwritten: joined(overlay, stored, was.rows.size > 0 ? was.turns : rows.turns),
  };
}

function onlyRegrows(was: Overlay, { window }: WindowRows): boolean {
  return window.every((row) => was.rows.has(row.id));
}

function marksMoved(was: TurnMarks, now: TurnMarks): boolean {
  return (
    was.opened.length !== now.opened.length ||
    now.opened.some((each) => {
      const then = openedOf(was, each);

      return then === undefined || !sameOpened(then, each);
    })
  );
}

function withOverlay(rows: readonly PooledTurn[], overlay: Overlay): readonly PooledTurn[] {
  if (overlay.rows.size === 0) return rows;

  return [...rows.filter((turn) => !overlay.rows.has(turn.id)), ...overlay.rows.values()].toSorted(
    (one, other) => other.seq - one.seq,
  );
}

function guarded<A>(kept: Effect.Effect<A>, failed: A): Effect.Effect<A> {
  return Effect.catchCause(kept, (cause) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.failCause(cause)
      : Effect.as(
          Effect.logWarning("Kept turns could not be written", Cause.squash(cause)),
          failed,
        ),
  );
}

function transcriptId({ agentId, call }: Transcript): string {
  return JSON.stringify([agentId, call]);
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
    const holds = new Map<string, number>();
    const drawns = new Set<Drawn>();

    const overlays = new Map<string, Map<string, Overlay>>();

    const overlayOf = (transcript: Transcript) =>
      overlays.get(transcript.agentId)?.get(transcript.call) ?? NO_OVERLAY;

    const overlaySet = (transcript: Transcript, overlay: Overlay) => {
      const calls = overlays.get(transcript.agentId) ?? new Map<string, Overlay>();

      if (overlay.rows.size > 0) calls.set(transcript.call, overlay);
      else calls.delete(transcript.call);

      if (calls.size > 0) overlays.set(transcript.agentId, calls);
      else overlays.delete(transcript.agentId);
    };

    const writtenHeads = new Map<string, TranscriptHead>();

    const headMoved = (agentId: string, head: TranscriptHead) => {
      const was = writtenHeads.get(agentId);

      return was === undefined || !sameHead(was, head);
    };

    const headsWritten = (heads: readonly TranscriptHeadRow[], gone: readonly string[]) => {
      for (const row of heads) writtenHeads.set(row.id, row.head);

      for (const agentId of gone) writtenHeads.delete(agentId);
    };

    const holdsOf = (transcript: Transcript) => holds.get(transcriptId(transcript)) ?? 0;

    const counted = (transcript: Transcript, by: number) => {
      const count = holdsOf(transcript) + by;

      if (count > 0) holds.set(transcriptId(transcript), count);
      else holds.delete(transcriptId(transcript));

      return count;
    };

    let landings = 0;
    const stamps = new Map<string, number>();

    const stampOf = (transcript: Transcript) => stamps.get(transcriptId(transcript)) ?? 0;

    const stamped = (transcript: Transcript) => {
      landings += 1;
      stamps.set(transcriptId(transcript), landings);
    };

    const keptOf = (transcript: Transcript) =>
      holdsOf(transcript) > 0 ? Number.POSITIVE_INFINITY : TURNS_KEPT;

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

          const heads = yield* Scope.provide(holding)(
            pool.stand(TRANSCRIPT_HEAD, {
              redraw: () => Effect.void,
              confirmation: () => undefined,
              kept: KEPT_HEADS,
              owns: true,
            }),
          );

          const marks = decodeMarks(rows.stored);
          const kept = Option.getOrElse(marks, () => NO_MARKS);

          const stray = strayHeads(
            yield* keptHeadIds(yield* pool.collection(TRANSCRIPT_HEAD)),
            kept,
          );

          if (stray.length > 0) yield* heads.answer([], { gone: stray });
          writtenHeads.clear();
          stood = {
            collection,
            rows,
            heads,
            holding,
            marks: kept,
          };

          if (Option.isNone(marks)) {
            const gone = (yield* heldOf(collection, undefined)).map((turn) => turn.id);

            if (gone.length > 0) yield* rows.answer([], { gone, cursor: NO_MARKS });
          }

          return stood;
        }),
      ),
    );

    const landed = (
      transcript: Transcript,
      { rows, head, past, next }: Landed,
      following: Following,
    ): Effect.Effect<LandedAs> =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;
            const was = openedOf(held.marks, transcript);

            if (past && was === undefined) return LANDED.STALE;
            const messages = keptWindowMessages()(rows.window, rows.windowParts);
            const wasOverlay = overlayOf(transcript);

            const {
              stored: answered,
              overlay,
              writing,
              unwritten,
            } = overlaidOf(wasOverlay, rows, pooledOf(transcript, messages), past);

            const gaps = was?.gaps ?? [];

            const landing =
              past && answered.length === 0 && onlyRegrows(wasOverlay, rows)
                ? { rows: [], gone: [], gaps }
                : yield* Effect.map(heldOf(held.collection, transcript), (kept) =>
                    cappedOf(
                      kept,
                      answered,
                      landingOf(kept, gaps, rows.window, past),
                      keptOf(transcript),
                    ),
                  );

            if (messages.length !== rows.window.length) following.behind = true;
            const cursor = following.behind || overlay.rows.size > 0 ? was?.cursor : next;

            const { marks, out } = openedFirst(
              held.marks,
              {
                ...transcript,
                ...(cursor === undefined ? undefined : { cursor }),
                ...(landing.gaps.length === 0 ? undefined : { gaps: landing.gaps }),
                ...workerHeadOf(transcript, head),
              },
              (each) => holdsOf(each) > 0,
            );

            const outGone = yield* Effect.forEach(out, (each) =>
              Effect.map(heldOf(held.collection, each), (gone) => gone.map((turn) => turn.id)),
            );

            const gone = [...landing.gone, ...outGone.flat()];
            const wasMarks = held.marks;
            held.marks = marks;
            stamped(transcript);
            overlaySet(transcript, writing);

            if (landing.rows.length > 0 || gone.length > 0 || marksMoved(wasMarks, marks)) {
              yield* Effect.onError(
                held.rows.answer(landing.rows, { gone, cursor: held.marks }),
                () =>
                  Effect.sync(() => {
                    held.marks = wasMarks;
                    overlaySet(transcript, unwritten);
                  }),
              );
            }

            overlaySet(transcript, overlay);

            const headsGone = out
              .filter((each) => each.call === OWN_TRANSCRIPT)
              .map((each) => each.agentId);

            const heads = headsOf(transcript, head).filter((row) => headMoved(row.id, row.head));

            if (heads.length > 0 || headsGone.length > 0) {
              yield* held.heads.answer(heads, { gone: headsGone });
            }

            headsWritten(heads, headsGone);

            if (landing.rows.length === 0 || overlay !== wasOverlay) heardOf(transcript);

            return following.behind ? LANDED.PARTIAL : LANDED.WHOLE;
          }),
        ),
        LANDED.PARTIAL,
      );

    const forgetAgent: TurnsPool["forgetAgent"] = (agentId) =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;
            const gone = (yield* heldOf(held.collection, { agentId })).map((turn) => turn.id);
            held.marks = { opened: held.marks.opened.filter((each) => each.agentId !== agentId) };
            overlays.delete(agentId);
            writtenHeads.delete(agentId);

            yield* held.rows.answer([], { gone, cursor: held.marks });
            yield* held.heads.answer([], { gone: [agentId] });
            redrawn({ agentId });
          }),
        ),
        undefined,
      );

    const forgotten = (key: TurnsKey) =>
      key.callId === undefined
        ? forgetAgent(key.agentId)
        : guarded(
            turns.withPermits(1)(
              Effect.gen(function* () {
                const transcript = transcriptOf(key);
                const held = yield* standing;
                const gone = (yield* heldOf(held.collection, transcript)).map((turn) => turn.id);

                held.marks = {
                  opened: held.marks.opened.filter((each) => !sameTranscript(each, transcript)),
                };
                overlaySet(transcript, NO_OVERLAY);

                yield* held.rows.answer([], { gone, cursor: held.marks });
                redrawn(transcript);
              }),
            ),
            undefined,
          );

    const lost = new Set<string>();

    const redrawn = (of: TurnsOf) => {
      for (const drawn of drawns) {
        if (
          drawn.transcript.agentId === of.agentId &&
          (of.call === undefined || drawn.transcript.call === of.call)
        ) {
          drawn.heard();
        }
      }
    };

    const heardOf = (transcript: Transcript) => {
      for (const drawn of drawns) {
        if (sameTranscript(drawn.transcript, transcript)) drawn.heard();
      }
    };

    const broke = (
      key: TurnsKey,
      stood: SubscriptionRef.SubscriptionRef<TranscriptState>,
      cause: FailureFacts,
      gone: boolean,
    ) =>
      Effect.andThen(
        Effect.sync(() => {
          if (gone) lost.add(transcriptId(transcriptOf(key)));
          heardOf(transcriptOf(key));
        }),
        SubscriptionRef.set(stood, { kind: LIVE_STATE.BROKEN, cause }),
      );

    const attempt = (
      key: TurnsKey,
      stood: SubscriptionRef.SubscriptionRef<TranscriptState>,
    ): Effect.Effect<boolean> =>
      Effect.gen(function* () {
        const transcript = transcriptOf(key);
        const held = yield* standing;
        const following: Following = { behind: false };
        const stale = yield* Deferred.make<void>();
        const replies = heldReplies();
        let gone = false;

        const sealed = (poll: boolean, after: string | undefined, cursor: string) =>
          Effect.map(
            dependencies.seal({ key, poll, after, cursor, held: replies.name() }),
            (answer) => {
              gone = "failure" in answer && answer.gone === true;

              return "failure" in answer ? answer : withoutCounts(answer);
            },
          );

        const first = yield* firstRead(
          sealed(false, undefined, openedOf(held.marks, transcript)?.cursor ?? AGENT_CURSOR_START),
        );

        if ("failure" in first) {
          yield* broke(key, stood, liveFailureFacts(first), gone);

          if (gone) return yield* Effect.as(forgotten(key), false);

          return first.failure !== LIVE_SIGNED_OUT.failure;
        }

        const followed = followTakingRows(
          {
            poll: (after, cursor) => sealed(true, after, cursor ?? AGENT_CURSOR_START),
          },
          first,
          AGENT_TRANSCRIPT_READ.rows,
          (rows, _standing, read) =>
            Effect.flatMap(
              landed(
                transcript,
                {
                  rows: replies.completed(rows, {
                    past: deltaOf(read),
                    snapshot: read.queries.windowParts?.snapshot,
                  }),
                  head: read.head,
                  past: deltaOf(read),
                  next: cursorOf(read),
                },
                following,
              ),
              (as) =>
                as === LANDED.STALE
                  ? Deferred.succeed(stale, undefined)
                  : Effect.andThen(
                      Effect.sync(() => lost.delete(transcriptId(transcript))),
                      SubscriptionRef.set(stood, transcriptStood(rows)),
                    ),
            ),
        );

        const settled = followed.pipe(
          Effect.as(true),
          Effect.catch((broken) =>
            Effect.andThen(
              broke(key, stood, brokenBy(broken.reason), gone),
              broken.reason !== LIVE_GONE
                ? Effect.succeed(true)
                : gone
                  ? Effect.as(forgotten(key), false)
                  : Effect.succeed(false),
            ),
          ),
        );

        const restarts = yield* Effect.raceFirst(
          Effect.map(settled, Option.some),
          Effect.as(Deferred.await(stale), Option.none<boolean>()),
        );

        return Option.isNone(restarts) ? yield* attempt(key, stood) : restarts.value;
      });

    const capped = (transcript: Transcript) =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            if (holdsOf(transcript) > 0) return;
            const held = yield* standing;
            const opened = openedOf(held.marks, transcript);

            if (opened === undefined) return;
            const kept = yield* heldOf(held.collection, transcript);

            if (kept.length <= TURNS_KEPT) return;
            const landing = cappedOf(kept, [], { gone: [], gaps: opened.gaps ?? [] }, TURNS_KEPT);
            held.marks = withGaps(held.marks, transcript, landing.gaps);

            yield* held.rows.answer([], { gone: landing.gone, cursor: held.marks });
          }),
        ),
        undefined,
      );

    const beforeOf = (held: Stood, transcript: Transcript) =>
      Effect.gen(function* () {
        const opened = openedOf(held.marks, transcript);

        if (opened === undefined) return undefined;
        const gap = newestGap(opened.gaps ?? []);

        if (gap !== undefined) return gap.above;

        return lowestOf(yield* heldOf(held.collection, transcript));
      });

    const pageLanded = (
      transcript: Transcript,
      before: number,
      stamp: number,
      answer: AgentOlderAnswer,
    ): Effect.Effect<Page> =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;

            if (stampOf(transcript) !== stamp) return PAGE.STALE;

            if ((yield* beforeOf(held, transcript)) !== before) return PAGE.STALE;
            const opened = openedOf(held.marks, transcript);
            const answered = pooledOf(transcript, answer.messages);

            if (answered.length === 0 && answer.before !== undefined)
              return { unread: brokenBy(ROW_UNDECODED) };
            const kept = yield* heldOf(held.collection, transcript);

            const landing = pageLandingOf(
              kept,
              opened?.gaps ?? [],
              answered,
              before,
              answer.before !== undefined,
            );

            held.marks = withGaps(held.marks, transcript, landing.gaps);
            yield* held.rows.answer(answered, { gone: landing.gone, cursor: held.marks });

            for (const drawn of drawns) {
              if (sameTranscript(drawn.transcript, transcript)) drawn.paged();
            }

            return answered.length > 0 || landing.gaps.length > 0 ? PAGE.MORE : PAGE.DONE;
          }),
        ),
        PAGE_UNKEPT,
      );

    const olderPage = (key: TurnsKey): Effect.Effect<Asked> =>
      Effect.gen(function* () {
        const transcript = transcriptOf(key);
        const stamp = stampOf(transcript);
        const before = yield* beforeOf(yield* standing, transcript);

        if (before === undefined) return { page: PAGE.DONE, before };
        const answer = yield* dependencies.before(key, String(before));

        if ("failure" in answer) {
          if (answer.gone !== true) return { page: { unread: liveFailureFacts(answer) }, before };

          return yield* Effect.as(forgotten(key), { page: PAGE.DONE, before });
        }

        return { page: yield* pageLanded(transcript, before, stamp, answer), before };
      });

    const olderOf = (key: TurnsKey): Effect.Effect<OlderPage> =>
      Effect.gen(function* () {
        const transcript = transcriptOf(key);
        let asked: Asked = { page: PAGE.STALE, before: undefined };

        while (asked.page === PAGE.STALE) asked = yield* olderPage(key);

        yield* capped(transcript);

        if (asked.page !== PAGE.MORE) return asked.page;
        const next = yield* beforeOf(yield* standing, transcript);

        return next === asked.before ? PAGE.DONE : PAGE.MORE;
      });

    const reads = yield* RcMap.make({
      lookup: (key: TranscriptKey) =>
        Effect.gen(function* () {
          const stood = yield* SubscriptionRef.make<TranscriptState>({ kind: LIVE_STATE.WAITING });
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => overlaySet(transcriptOf(key), NO_OVERLAY)),
          );
          yield* Effect.forkScoped(restarting(attempt(key, stood)));

          return stood;
        }),
    });

    const borrowed: TurnsPool["borrowed"] = (key) =>
      !lost.has(transcriptId({ agentId: key.agentId, call: OWN_TRANSCRIPT })) &&
      !lost.has(transcriptId(transcriptOf(key)))
        ? Option.some(RcMap.get(reads, key))
        : Option.none();

    const forget = guarded(
      turns.withPermits(1)(
        Effect.gen(function* () {
          const held = yield* standing;
          const gone = (yield* heldOf(held.collection, undefined)).map((turn) => turn.id);
          held.marks = NO_MARKS;
          overlays.clear();
          writtenHeads.clear();

          yield* held.rows.answer([], { gone, cursor: held.marks });
          const heads = yield* keptHeadIds(yield* pool.collection(TRANSCRIPT_HEAD));
          yield* held.heads.answer([], { gone: heads });
          yield* letGo;
        }),
      ),
      undefined,
    );

    const drawn: TurnsPool["drawn"] = (key, answered, shows) =>
      Effect.scoped(
        Effect.gen(function* () {
          const held = yield* standing;
          const { collection } = held;
          const transcript = transcriptOf(key);

          yield* Effect.acquireRelease(
            Effect.sync(() => counted(transcript, 1)),
            () => (counted(transcript, -1) > 0 ? Effect.void : capped(transcript)),
          );

          yield* RcMap.get(reads, new TranscriptKey(key));

          const query = yield* Effect.acquireRelease(
            Effect.sync(() => drawnQuery(collection, transcript, firstShown(shows))),
            (made) => Effect.promise(() => made.cleanup()),
          );

          const moved = yield* Deferred.make<void>();
          const prefetches = yield* Queue.sliding<void>(1);
          let prefetched: number | undefined;
          let read = false;
          let heard = false;

          const lay = () => {
            if (!read) return;

            if (pool.standing(TURN)?.collection !== collection) {
              Deferred.doneUnsafe(moved, Effect.void);

              return;
            }

            const opened = openedOf(held.marks, transcript);

            if (opened === undefined && !heard) return;
            heard = true;
            answered(
              aboveGap(
                withOverlay(
                  query.toArray.map((row) => rowOf<PooledTurn, object>(row)),
                  overlayOf(transcript),
                ),
                opened,
              ),
            );
            const gap = newestGap(opened?.gaps ?? []);

            if (gap !== undefined && gap.above > (prefetched ?? Number.NEGATIVE_INFINITY)) {
              prefetched = gap.above;
              Queue.offerUnsafe(prefetches, undefined);
            }
          };

          const frames = yield* Queue.sliding<void>(1);
          let framing = false;
          let waiting = false;

          const drafted = () => {
            const streaming = overlayOf(transcript).rows.size > 0;
            waiting = streaming && framing;

            if (waiting) return;

            if (streaming) {
              framing = true;
              Queue.offerUnsafe(frames, undefined);
            }

            lay();
          };

          const frameEnded = Effect.sync(() => {
            framing = false;

            if (waiting) drafted();
          });

          let limit = 0;

          const widened = (to: number) =>
            Effect.promise(async () => {
              if (to <= limit) return;
              limit = to;
              await query.utils.setWindow({ offset: 0, limit });
            });

          const widens = yield* Queue.sliding<number>(1);

          const drawing: Drawn = {
            transcript,
            paged: () => {
              Queue.offerUnsafe(widens, Number.MAX_SAFE_INTEGER);
              lay();
            },
            heard: () => {
              heard = true;
              drafted();
            },
          };

          yield* Effect.acquireRelease(
            Effect.sync(() => drawns.add(drawing)),
            () => Effect.sync(() => drawns.delete(drawing)),
          );
          yield* Effect.forkScoped(
            Effect.forever(Effect.andThen(Queue.take(prefetches), olderOf(key))),
          );
          yield* Effect.forkScoped(Effect.forever(Effect.flatMap(Queue.take(widens), widened)));
          yield* Effect.forkScoped(
            Effect.forever(
              Queue.take(frames).pipe(
                Effect.andThen(Effect.sleep(STREAMING_FRAME)),
                Effect.andThen(frameEnded),
              ),
            ),
          );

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
          yield* Effect.forkScoped(Effect.andThen(Effect.sleep(0), widened(TURNS_KEPT)));
          yield* Deferred.await(moved);
        }),
      );

    const now: TurnsPool["now"] = (key, shows) =>
      Effect.gen(function* () {
        const held = yield* standing;
        const transcript = transcriptOf(key);
        const opened = openedOf(held.marks, transcript);

        if (opened === undefined) return undefined;
        const turns = yield* rowsNow(pool, TURN, newestTurns(transcript, firstShown(shows)));

        return turns && aboveGap(withOverlay(turns, overlayOf(transcript)), opened);
      });

    const kept: TurnsPool["kept"] = (key) =>
      guarded(
        Effect.gen(function* () {
          const held = yield* standing;
          const transcript = transcriptOf(key);
          const opened = openedOf(held.marks, transcript);

          if (opened === undefined) return NOTHING_KEPT;
          const turns = yield* newestOf(pool, held.collection, transcript, TURNS_FIRST_DRAWN);

          const head =
            transcript.call === OWN_TRANSCRIPT
              ? yield* keptHeadOf(pool, yield* pool.collection(TRANSCRIPT_HEAD), key.agentId)
              : opened.head;

          const messages = aboveGap(turns, opened)
            .toSorted((one, other) => one.seq - other.seq)
            .map(({ agentId: _agentId, call: _call, ...message }) => message);

          return { landed: true, messages, head };
        }),
        NOTHING_KEPT,
      );

    return {
      forgetAgent,
      drawn,
      now,
      older: olderOf,
      borrowed,
      forget,
      headsStood: Effect.asVoid(standing),
      kept,
    };
  });
}
