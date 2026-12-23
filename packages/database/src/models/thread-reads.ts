import { and, eq, inArray, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { chatColumns, inboxMessage } from "../schemas/inbox-message.js";
import { READ_KEY, readTable } from "../schemas/read.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { InstantColumnSchema } from "./columns.js";

export interface ThreadRef {
  readonly agentId: string;
  readonly threadId: string;
}

export interface ThreadReadMark {
  readonly agentId: string;
  readonly threadId: string;
  readonly readThrough: Date | null;
  readonly markedUnread: boolean;
  readonly doneThrough: Date | null;
}

const ThreadRequestSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  threadId: Schema.String,
});

type ThreadRequest = typeof ThreadRequestSchema.Type;

const threadOf = ({ userId, agentId, threadId }: ThreadRequest) => ({
  subject: {
    userId: sql<string>`${userId}::text`.as(readTable.userId.name),
    agentId: sql<string>`${inboxMessage.agentId}`.as(readTable.agentId.name),
    threadRootMessageId: sql<string>`${inboxMessage.id}`.as(readTable.threadRootMessageId.name),
  },
  where: and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, threadId)),
});

const instant = (at: Date | null, column: AnyPgColumn) =>
  sql<Date | null>`${at === null ? null : at.toISOString()}::timestamptz`.as(column.name);

const markLooked = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ThreadRequestSchema.fields,
    now: Schema.Date,
    opened: Schema.Boolean,
  }),
  Result: TxidRowSchema,
  execute: ({ now, opened, ...thread }) =>
    Database.use((db) => {
      const { subject, where } = threadOf(thread);

      return db
        .insert(readTable)
        .select(
          db
            .select({ ...subject, readThrough: instant(now, readTable.readThrough) })
            .from(inboxMessage)
            .where(where),
        )
        .onConflictDoUpdate({
          ...READ_KEY.THREAD,
          set: {
            readThrough: sql`greatest(${readTable.readThrough}, excluded.read_through)`,
            ...(opened ? { markedUnread: false } : undefined),
          },
        })
        .returning(TXID_RETURNING);
    }),
});

const markUnread = SqlSchema.findAll({
  Request: Schema.Struct({ ...ThreadRequestSchema.fields, through: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ through, ...thread }) =>
    Database.use((db) => {
      const { subject, where } = threadOf(thread);

      return db
        .insert(readTable)
        .select(
          db
            .select({
              ...subject,
              readThrough: instant(through, readTable.readThrough),
              markedUnread: sql<boolean>`true`.as(readTable.markedUnread.name),
            })
            .from(inboxMessage)
            .where(where),
        )
        .onConflictDoUpdate({
          ...READ_KEY.THREAD,
          set: { readThrough: sql`excluded.read_through`, markedUnread: true },
        })
        .returning(TXID_RETURNING);
    }),
});

const DONE_KEPT = sql`case when excluded.done_through is null then null else greatest(${readTable.doneThrough}, excluded.done_through) end`;

const setDone = SqlSchema.findAll({
  Request: Schema.Struct({ ...ThreadRequestSchema.fields, through: Schema.NullOr(Schema.Date) }),
  Result: TxidRowSchema,
  execute: ({ through, ...thread }) =>
    Database.use((db) => {
      const { subject, where } = threadOf(thread);

      return db
        .insert(readTable)
        .select(
          db
            .select({ ...subject, doneThrough: instant(through, readTable.doneThrough) })
            .from(inboxMessage)
            .where(where),
        )
        .onConflictDoUpdate({
          ...READ_KEY.THREAD,
          set: { doneThrough: DONE_KEPT },
          setWhere: sql`${readTable.doneThrough} is distinct from ${DONE_KEPT}`,
        })
        .returning(TXID_RETURNING);
    }),
});

const MarksRequestSchema = Schema.Struct({
  userId: Schema.String,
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
    doneThrough: Schema.NullOr(InstantColumnSchema),
  }),
  execute: ({ userId, agentIds, threadIds }) =>
    Database.use((db) =>
      db
        .select({
          agentId: chatColumns.agentId,
          threadId: chatColumns.id,
          readThrough: readTable.readThrough,
          markedUnread: readTable.markedUnread,
          doneThrough: readTable.doneThrough,
        })
        .from(readTable)
        .innerJoin(inboxMessage, eq(inboxMessage.id, readTable.threadRootMessageId))
        .where(
          and(
            eq(readTable.userId, userId),
            inArray(inboxMessage.agentId, [...agentIds]),
            inArray(inboxMessage.chatId, [...threadIds]),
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
      readThreadMarks(userId, [{ agentId: thread.agentId, threadId: thread.threadId }]),
      ([kept]) => ({ doneThrough: kept?.doneThrough ?? null }),
    );
  });
}

export function readThreadMarks(
  userId: string,
  threads: ReadonlyArray<ThreadRef>,
): AgentStoreEffect<readonly ThreadReadMark[]> {
  if (threads.length === 0) return Effect.succeed([]);

  const agentIds = [...new Set(threads.map((thread) => thread.agentId))];
  const threadIds = [...new Set(threads.map((thread) => thread.threadId))];

  return Effect.map(findThreadMarks({ userId, agentIds, threadIds }), (threadRows) => {
    const marks = byAgentThenThread(threadRows);

    return threads.map(({ agentId, threadId }) => {
      const own = marks.get(agentId)?.get(threadId);

      return {
        agentId,
        threadId,
        readThrough: own?.readThrough ?? null,
        markedUnread: own?.markedUnread ?? false,
        doneThrough: own?.doneThrough ?? null,
      };
    });
  });
}
