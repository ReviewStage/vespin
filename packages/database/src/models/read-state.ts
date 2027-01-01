import { and, eq, inArray, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRows } from "../core/rows.js";
import type { AccountDatabase } from "../core/scoped-db.js";
import { CURRENT_TXID } from "../core/txid.js";
import { READ_STATE_TARGET, type ReadStateTargetKind } from "../read-state-vocabulary.js";
import { readState } from "../schemas/read-state.js";

type ReadStateEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export type ReadStateTarget =
  | {
      readonly kind: Exclude<ReadStateTargetKind, typeof READ_STATE_TARGET.MANAGER_CHAT_THREAD>;
      readonly id: string;
    }
  | {
      readonly kind: typeof READ_STATE_TARGET.MANAGER_CHAT_THREAD;
      readonly agentId: string;
      readonly threadId: string;
    };

export interface ReadStateMark {
  readonly readThrough: Date | null;
  readonly markedUnread: boolean;
  readonly doneThrough: Date | null;
}

export interface ReadStateMarked extends ReadStateMark {
  readonly txid: string | undefined;
}

const UNMARKED: ReadStateMark = { readThrough: null, markedUnread: false, doneThrough: null };

const TargetKindSchema = Schema.Literals(Object.values(READ_STATE_TARGET));

const KeySchema = Schema.Struct({
  userId: Schema.String,
  targetKind: TargetKindSchema,
  targetId: Schema.String,
  scopeId: Schema.String,
});

const MARK_COLUMNS = {
  readThrough: readState.readThrough,
  markedUnread: readState.markedUnread,
  doneThrough: readState.doneThrough,
};

const READ_KEPT = sql`greatest(${readState.readThrough}, excluded.read_through)`;

const DONE_KEPT = sql`case when excluded.done_through is null then null else greatest(${readState.doneThrough}, excluded.done_through) end`;

const UNREAD_FROM = sql`coalesce(excluded.read_through, ${readState.readThrough})`;

const MOVE = { READ: "read", SEEN: "seen", UNREAD: "unread", DONE: "done" } as const;

type Move = (typeof MOVE)[keyof typeof MOVE];

const MOVES: Record<Move, Partial<Record<keyof ReadStateMark, SQL>>> = {
  [MOVE.READ]: { readThrough: READ_KEPT, markedUnread: sql`false` },
  [MOVE.SEEN]: { readThrough: READ_KEPT },
  [MOVE.UNREAD]: { readThrough: UNREAD_FROM, markedUnread: sql`true` },
  [MOVE.DONE]: { doneThrough: DONE_KEPT },
};

const upsertMark = findRows({
  Request: Schema.Struct({
    ...KeySchema.fields,
    readThrough: Schema.NullOr(Schema.Date),
    markedUnread: Schema.Boolean,
    doneThrough: Schema.NullOr(Schema.Date),
    move: Schema.Literals(Object.values(MOVE)),
  }),
  execute: ({ move, ...row }) => {
    const set = MOVES[move];
    const { readThrough, markedUnread, doneThrough } = { ...MARK_COLUMNS, ...set };

    return Database.use((db) =>
      db
        .insert(readState)
        .values(row)
        .onConflictDoUpdate({
          target: [readState.userId, readState.targetKind, readState.targetId, readState.scopeId],
          set,
          setWhere: sql`(${readState.readThrough}, ${readState.markedUnread}, ${readState.doneThrough}) is distinct from (${readThrough}, ${markedUnread}, ${doneThrough})`,
        })
        .returning({ ...MARK_COLUMNS, txid: CURRENT_TXID }),
    );
  },
});

const findMarks = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    targetKinds: Schema.Array(TargetKindSchema),
    targetIds: Schema.Array(Schema.String),
    scopeIds: Schema.Array(Schema.String),
  }),
  execute: ({ userId, targetKinds, targetIds, scopeIds }) =>
    Database.use((db) =>
      db
        .select({
          targetKind: readState.targetKind,
          targetId: readState.targetId,
          scopeId: readState.scopeId,
          ...MARK_COLUMNS,
        })
        .from(readState)
        .where(
          and(
            eq(readState.userId, userId),
            inArray(readState.targetKind, [...targetKinds]),
            inArray(readState.targetId, [...targetIds]),
            inArray(readState.scopeId, [...scopeIds]),
          ),
        ),
    ),
});

const deleteTargets = SqlSchema.void({
  Request: Schema.Struct({
    targetKinds: Schema.Array(TargetKindSchema),
    targetIds: Schema.Array(Schema.String),
  }),
  execute: ({ targetKinds, targetIds }) =>
    Database.use((db) =>
      db
        .delete(readState)
        .where(
          and(
            inArray(readState.targetKind, [...targetKinds]),
            inArray(readState.targetId, [...targetIds]),
          ),
        ),
    ),
});

export function readersMarkOn(
  { userId }: Pick<AccountDatabase, "userId">,
  kind: Exclude<ReadStateTargetKind, typeof READ_STATE_TARGET.MANAGER_CHAT_THREAD>,
  id: string | SQLWrapper,
): SQL | undefined {
  return and(
    eq(readState.userId, userId),
    eq(readState.targetKind, kind),
    eq(readState.targetId, sql`${id}::text`),
    eq(readState.scopeId, ""),
  );
}

interface Key {
  readonly targetKind: ReadStateTargetKind;
  readonly targetId: string;
  readonly scopeId: string;
}

function keyOf(target: ReadStateTarget): Key {
  return target.kind === READ_STATE_TARGET.MANAGER_CHAT_THREAD
    ? { targetKind: target.kind, targetId: target.agentId, scopeId: target.threadId }
    : { targetKind: target.kind, targetId: target.id, scopeId: "" };
}

function nameOf({ targetKind, targetId, scopeId }: Key): string {
  return JSON.stringify([targetKind, targetId, scopeId]);
}

function marked(
  db: AccountDatabase,
  target: ReadStateTarget,
  move: Move,
  row: Partial<ReadStateMark>,
): ReadStateEffect<ReadStateMarked> {
  return Effect.flatMap(
    upsertMark({ userId: db.userId, ...keyOf(target), ...UNMARKED, ...row, move }),
    ([written]): ReadStateEffect<ReadStateMarked> =>
      written === undefined
        ? Effect.map(readReadState(db, target), (kept) => ({ ...kept, txid: undefined }))
        : Effect.succeed(written),
  );
}

export function markTargetRead(db: AccountDatabase, target: ReadStateTarget, through: Date) {
  return marked(db, target, MOVE.READ, { readThrough: through });
}

export function markTargetSeen(db: AccountDatabase, target: ReadStateTarget, through: Date) {
  return marked(db, target, MOVE.SEEN, { readThrough: through });
}

export function markTargetUnread(db: AccountDatabase, target: ReadStateTarget, through?: Date) {
  return marked(db, target, MOVE.UNREAD, {
    readThrough: through ?? null,
    markedUnread: true,
  });
}

export function markTargetDone(db: AccountDatabase, target: ReadStateTarget, through: Date | null) {
  return marked(db, target, MOVE.DONE, { doneThrough: through });
}

export function readReadState(
  db: AccountDatabase,
  target: ReadStateTarget,
): ReadStateEffect<ReadStateMark> {
  return Effect.map(readReadStates(db, [target]), ([mark]) => mark ?? UNMARKED);
}

export function readReadStates(
  { userId }: AccountDatabase,
  targets: readonly ReadStateTarget[],
): ReadStateEffect<readonly ReadStateMark[]> {
  if (targets.length === 0) return Effect.succeed([]);

  const keys = targets.map(keyOf);

  const request = {
    userId,
    targetKinds: [...new Set(keys.map((key) => key.targetKind))],
    targetIds: [...new Set(keys.map((key) => key.targetId))],
    scopeIds: [...new Set(keys.map((key) => key.scopeId))],
  };

  return Effect.map(findMarks(request), (rows) => {
    const marks = new Map(
      rows.map(({ readThrough, markedUnread, doneThrough, ...key }) => [
        nameOf(key),
        { readThrough, markedUnread, doneThrough },
      ]),
    );

    return keys.map((key) => marks.get(nameOf(key)) ?? UNMARKED);
  });
}

export function deleteReadStateForTargets(
  kind: ReadStateTargetKind,
  targetIds: readonly string[],
): ReadStateEffect<void> {
  return deleteOf([kind], targetIds);
}

export function deleteReadStateForAgents(agentIds: readonly string[]): ReadStateEffect<void> {
  return deleteOf([READ_STATE_TARGET.AGENT, READ_STATE_TARGET.MANAGER_CHAT_THREAD], agentIds);
}

function deleteOf(
  targetKinds: readonly ReadStateTargetKind[],
  targetIds: readonly string[],
): ReadStateEffect<void> {
  return targetIds.length === 0 ? Effect.void : deleteTargets({ targetKinds, targetIds });
}
