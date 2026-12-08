import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { threadRead } from "../schemas/thread-read.js";
import { THREAD_KIND, type ThreadKind } from "../thread-read-vocabulary.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { InstantColumnSchema } from "./columns.js";

export interface ThreadRef {
  readonly agentId: string;
  readonly kind: ThreadKind;
  readonly threadId: string;
}

export interface ThreadReadMark {
  readonly agentId: string;
  readonly threadId: string;
  readonly readThrough: Date | null;
  readonly markedUnread: boolean;
  readonly remindAt: Date | null;
  readonly remindThrough: Date | null;
  readonly remindMessageId: string | null;
  readonly doneThrough: Date | null;
}

const ThreadKindSchema = Schema.Literals(Object.values(THREAD_KIND));

const ThreadRequestSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  kind: ThreadKindSchema,
  threadId: Schema.String,
});

const THREAD_KEY = [
  threadRead.userId,
  threadRead.agentId,
  threadRead.threadKind,
  threadRead.threadId,
];

const markLooked = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ThreadRequestSchema.fields,
    now: Schema.Date,
    opened: Schema.Boolean,
  }),
  Result: TxidRowSchema,
  execute: ({ userId, agentId, kind, threadId, now, opened }) =>
    Database.use((db) =>
      db
        .insert(threadRead)
        .values({ userId, agentId, threadKind: kind, threadId, readThrough: now })
        .onConflictDoUpdate({
          target: THREAD_KEY,
          set: {
            readThrough: sql`greatest(${threadRead.readThrough}, excluded.read_through)`,
            ...(opened ? { markedUnread: false } : undefined),
          },
        })
        .returning(TXID_RETURNING),
    ),
});

const markUnread = SqlSchema.findAll({
  Request: Schema.Struct({ ...ThreadRequestSchema.fields, through: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ userId, agentId, kind, threadId, through }) =>
    Database.use((db) =>
      db
        .insert(threadRead)
        .values({
          userId,
          agentId,
          threadKind: kind,
          threadId,
          readThrough: through,
          markedUnread: true,
        })
        .onConflictDoUpdate({
          target: THREAD_KEY,
          set: { readThrough: sql`excluded.read_through`, markedUnread: true },
        })
        .returning(TXID_RETURNING),
    ),
});

const setReminder = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ThreadRequestSchema.fields,
    at: Schema.Date,
    through: Schema.Date,
    messageId: Schema.NullOr(Schema.String),
  }),
  Result: TxidRowSchema,
  execute: ({ userId, agentId, kind, threadId, at, through, messageId }) =>
    Database.use((db) =>
      db
        .insert(threadRead)
        .values({
          userId,
          agentId,
          threadKind: kind,
          threadId,
          remindAt: at,
          remindThrough: through,
          remindMessageId: messageId,
        })
        .onConflictDoUpdate({
          target: THREAD_KEY,
          set: {
            remindAt: sql`excluded.remind_at`,
            remindThrough: sql`excluded.remind_through`,
            remindMessageId: sql`excluded.remind_message_id`,
          },
        })
        .returning(TXID_RETURNING),
    ),
});

const clearReminder = SqlSchema.findAll({
  Request: ThreadRequestSchema,
  Result: TxidRowSchema,
  execute: ({ userId, agentId, kind, threadId }) =>
    Database.use((db) =>
      db
        .update(threadRead)
        .set({ remindAt: null, remindThrough: null, remindMessageId: null })
        .where(
          and(
            eq(threadRead.userId, userId),
            eq(threadRead.agentId, agentId),
            eq(threadRead.threadKind, kind),
            eq(threadRead.threadId, threadId),
            isNotNull(threadRead.remindAt),
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const DONE_KEPT = sql`case when excluded.done_through is null then null else greatest(${threadRead.doneThrough}, excluded.done_through) end`;

const setDone = SqlSchema.findAll({
  Request: Schema.Struct({ ...ThreadRequestSchema.fields, through: Schema.NullOr(Schema.Date) }),
  Result: TxidRowSchema,
  execute: ({ userId, agentId, kind, threadId, through }) =>
    Database.use((db) =>
      db
        .insert(threadRead)
        .values({ userId, agentId, threadKind: kind, threadId, doneThrough: through })
        .onConflictDoUpdate({
          target: THREAD_KEY,
          set: { doneThrough: DONE_KEPT },
          setWhere: sql`${threadRead.doneThrough} is distinct from ${DONE_KEPT}`,
        })
        .returning(TXID_RETURNING),
    ),
});

const MarksRequestSchema = Schema.Struct({
  userId: Schema.String,
  kind: ThreadKindSchema,
  agentIds: Schema.Array(Schema.String),
  threadIds: Schema.Array(Schema.String),
});

const findThreadMarks = SqlSchema.findAll({
  Request: MarksRequestSchema,
  Result: Schema.Struct({
    agentId: Schema.String,
    threadId: Schema.String,
    readThrough: Schema.NullOr(InstantColumnSchema),
    markedUnread: Schema.Boolean,
    remindAt: Schema.NullOr(InstantColumnSchema),
    remindThrough: Schema.NullOr(InstantColumnSchema),
    remindMessageId: Schema.NullOr(Schema.String),
    doneThrough: Schema.NullOr(InstantColumnSchema),
  }),
  execute: ({ userId, kind, agentIds, threadIds }) =>
    Database.use((db) =>
      db
        .select({
          agentId: threadRead.agentId,
          threadId: threadRead.threadId,
          readThrough: threadRead.readThrough,
          markedUnread: threadRead.markedUnread,
          remindAt: threadRead.remindAt,
          remindThrough: threadRead.remindThrough,
          remindMessageId: threadRead.remindMessageId,
          doneThrough: threadRead.doneThrough,
        })
        .from(threadRead)
        .where(
          and(
            eq(threadRead.userId, userId),
            eq(threadRead.threadKind, kind),
            inArray(threadRead.agentId, [...agentIds]),
            inArray(threadRead.threadId, [...threadIds]),
          ),
        ),
    ),
});

function byAgentThenThread<Row extends { readonly agentId: string; readonly threadId: string }>(
  rows: readonly Row[],
): Map<string, Map<string, Row>> {
  const index = new Map<string, Map<string, Row>>();

  for (const row of rows) {
    const byThread = index.get(row.agentId) ?? new Map<string, Row>();

    byThread.set(row.threadId, row);
    index.set(row.agentId, byThread);
  }

  return index;
}

const txidOf = (rows: ReadonlyArray<{ readonly txid: string }>) => rows[0]?.txid;

const threadRequest = (userId: string, thread: ThreadRef) => ({
  userId,
  agentId: thread.agentId,
  kind: thread.kind,
  threadId: thread.threadId,
});

export function markThreadRead(
  userId: string,
  thread: ThreadRef,
  now: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markLooked({ ...threadRequest(userId, thread), now, opened: true }), txidOf);
}

export function markThreadSeen(
  userId: string,
  thread: ThreadRef,
  now: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markLooked({ ...threadRequest(userId, thread), now, opened: false }), txidOf);
}

export function markThreadUnread(
  userId: string,
  thread: ThreadRef,
  through: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markUnread({ ...threadRequest(userId, thread), through }), txidOf);
}

export function remindThread(
  userId: string,
  thread: ThreadRef,
  at: Date,
  through: Date,
  messageId: string | null,
): AgentStoreEffect<string | undefined> {
  return Effect.map(
    setReminder({ ...threadRequest(userId, thread), at, through, messageId }),
    txidOf,
  );
}

export function clearThreadReminder(
  userId: string,
  thread: ThreadRef,
): AgentStoreEffect<string | undefined> {
  return Effect.map(clearReminder(threadRequest(userId, thread)), txidOf);
}

export interface ThreadDoneKept {
  readonly doneThrough: Date | null;
  readonly txid?: string | undefined;
}

export function markThreadDone(
  userId: string,
  thread: ThreadRef,
  through: Date | null,
): AgentStoreEffect<ThreadDoneKept> {
  return Effect.flatMap(setDone({ ...threadRequest(userId, thread), through }), (rows) => {
    const txid = txidOf(rows);

    if (txid !== undefined) return Effect.succeed({ doneThrough: through, txid });

    return Effect.map(
      readThreadMarks(userId, thread.kind, [
        { agentId: thread.agentId, threadId: thread.threadId },
      ]),
      ([kept]) => ({ doneThrough: kept?.doneThrough ?? null }),
    );
  });
}

export function readThreadMarks(
  userId: string,
  kind: ThreadKind,
  threads: ReadonlyArray<Omit<ThreadRef, "kind">>,
): AgentStoreEffect<readonly ThreadReadMark[]> {
  if (threads.length === 0) return Effect.succeed([]);

  const agentIds = [...new Set(threads.map((thread) => thread.agentId))];
  const threadIds = [...new Set(threads.map((thread) => thread.threadId))];

  return Effect.map(findThreadMarks({ userId, kind, agentIds, threadIds }), (threadRows) => {
    const marks = byAgentThenThread(threadRows);

    return threads.map(({ agentId, threadId }) => {
      const own = marks.get(agentId)?.get(threadId);

      return {
        agentId,
        threadId,
        readThrough: own?.readThrough ?? null,
        markedUnread: own?.markedUnread ?? false,
        remindAt: own?.remindAt ?? null,
        remindThrough: own?.remindThrough ?? null,
        remindMessageId: own?.remindMessageId ?? null,
        doneThrough: own?.doneThrough ?? null,
      };
    });
  });
}
