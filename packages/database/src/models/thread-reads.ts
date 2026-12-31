import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { inboxItem } from "../schemas/inbox.js";
import { chatColumns, inboxMessage } from "../schemas/inbox-message.js";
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
  readonly doneThrough: Date | null;
}

const ThreadKindSchema = Schema.Literals(Object.values(THREAD_KIND));

const ThreadRequestSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  kind: ThreadKindSchema,
  threadId: Schema.String,
});

const THREAD_ROOT = alias(inboxMessage, "thread_root_message");

const THREAD_KEY = [
  threadRead.userId,
  threadRead.agentId,
  threadRead.threadKind,
  threadRead.threadId,
];

const threadColumns = ({ userId, agentId, kind, threadId }: typeof ThreadRequestSchema.Type) => ({
  userId,
  agentId,
  threadKind: kind,
  threadId,
  inboxMessageId: sql`(select ${inboxMessage.id} from ${inboxMessage} where ${inboxMessage.agentId} = ${agentId} and ${inboxMessage.chatId} = ${threadId})`,
});

const markLooked = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ThreadRequestSchema.fields,
    now: Schema.Date,
    opened: Schema.Boolean,
  }),
  Result: TxidRowSchema,
  execute: ({ now, opened, ...thread }) =>
    Database.use((db) =>
      db
        .insert(threadRead)
        .values({ ...threadColumns(thread), readThrough: now })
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
  execute: ({ through, ...thread }) =>
    Database.use((db) =>
      db
        .insert(threadRead)
        .values({
          ...threadColumns(thread),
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

const DONE_KEPT = sql`case when excluded.done_through is null then null else greatest(${threadRead.doneThrough}, excluded.done_through) end`;

const setDone = SqlSchema.findAll({
  Request: Schema.Struct({ ...ThreadRequestSchema.fields, through: Schema.NullOr(Schema.Date) }),
  Result: TxidRowSchema,
  execute: ({ through, ...thread }) =>
    Database.use((db) =>
      db
        .insert(threadRead)
        .values({ ...threadColumns(thread), doneThrough: through })
        .onConflictDoUpdate({
          target: THREAD_KEY,
          set: { doneThrough: DONE_KEPT },
          setWhere: sql`${threadRead.doneThrough} is distinct from ${DONE_KEPT}`,
        })
        .returning(TXID_RETURNING),
    ),
});

export const ASK_MARK = {
  READ: "read",
  SEEN: "seen",
  UNREAD: "unread",
  SETTLED: "settled",
} as const;

type AskMarkKind = (typeof ASK_MARK)[keyof typeof ASK_MARK];

const READ_KEPT = sql`greatest(${threadRead.readThrough}, excluded.read_through)`;

function askMarkMoves(mark: AskMarkKind, unreadThrough: Date | null) {
  const kept = {
    readThrough: sql`${threadRead.readThrough}`,
    markedUnread: sql`${threadRead.markedUnread}`,
    doneThrough: sql`${threadRead.doneThrough}`,
  };

  switch (mark) {
    case ASK_MARK.SEEN:
      return { ...kept, readThrough: READ_KEPT };
    case ASK_MARK.READ:
      return { ...kept, readThrough: READ_KEPT, markedUnread: sql`false` };
    case ASK_MARK.SETTLED:
      return { readThrough: READ_KEPT, markedUnread: sql`false`, doneThrough: DONE_KEPT };
    case ASK_MARK.UNREAD:
      return {
        ...kept,
        ...(unreadThrough === null ? undefined : { readThrough: sql`excluded.read_through` }),
        markedUnread: sql`true`,
      };
  }
}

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
    doneThrough: Schema.NullOr(InstantColumnSchema),
  }),
  execute: ({ userId, kind, agentIds, threadIds }) =>
    Database.use((db) =>
      db
        .select({
          agentId: chatColumns.agentId,
          threadId: chatColumns.id,
          readThrough: threadRead.readThrough,
          markedUnread: threadRead.markedUnread,
          doneThrough: threadRead.doneThrough,
        })
        .from(threadRead)
        .innerJoin(inboxMessage, eq(inboxMessage.id, threadRead.inboxMessageId))
        .where(
          and(
            eq(threadRead.userId, userId),
            eq(threadRead.threadKind, kind),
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

export function markAsksInThreads(
  db: MemberDatabase,
  asks: SQL | undefined,
  mark: AskMarkKind,
  unreadThrough: Date | null = null,
): AgentStoreEffect<ReadonlyArray<{ readonly txid: string }>> {
  const askedAt = sql<Date>`max(${chatColumns.createdAt})`;
  const threadId = sql<string>`coalesce(${chatColumns.threadRoot}, ${chatColumns.id})`;
  const through = sql<Date>`${unreadThrough?.toISOString() ?? null}::timestamptz`;
  const unread = mark === ASK_MARK.UNREAD;
  const moves = askMarkMoves(mark, unreadThrough);

  return Database.use((store) =>
    store
      .insert(threadRead)
      .select(
        db
          .selectInboxItems(
            {
              userId: sql<string>`${db.userId}::text`.as(threadRead.userId.name),
              agentId: inboxItem.agentId,
              threadKind: sql<ThreadKind>`${THREAD_KIND.MANAGER_CHAT}::text`.as(
                threadRead.threadKind.name,
              ),
              threadId: threadId.as(threadRead.threadId.name),
              inboxMessageId: sql<string>`${THREAD_ROOT.id}`.as(threadRead.inboxMessageId.name),
              readThrough: (unread ? through : askedAt).as(threadRead.readThrough.name),
              markedUnread: sql<boolean>`${unread}::boolean`.as(threadRead.markedUnread.name),
              doneThrough: (mark === ASK_MARK.SETTLED ? askedAt : sql<Date>`null::timestamptz`).as(
                threadRead.doneThrough.name,
              ),
            },
            asks,
          )
          .innerJoin(
            inboxMessage,
            and(
              eq(chatColumns.agentId, inboxItem.agentId),
              eq(chatColumns.id, inboxItem.key),
              eq(inboxMessage.itemId, inboxItem.id),
            ),
          )
          .innerJoin(
            THREAD_ROOT,
            and(eq(THREAD_ROOT.agentId, inboxItem.agentId), eq(THREAD_ROOT.chatId, threadId)),
          )
          .groupBy(inboxItem.agentId, threadId, THREAD_ROOT.id),
      )
      .onConflictDoUpdate({
        target: THREAD_KEY,
        set: moves,
        setWhere: sql`(${threadRead.readThrough}, ${threadRead.markedUnread}, ${threadRead.doneThrough}) is distinct from (${moves.readThrough}, ${moves.markedUnread}, ${moves.doneThrough})`,
      })
      .returning(TXID_RETURNING),
  );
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
        doneThrough: own?.doneThrough ?? null,
      };
    });
  });
}
