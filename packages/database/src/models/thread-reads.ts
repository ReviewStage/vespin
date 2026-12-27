import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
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

export const ASK_MARK = {
  READ: "read",
  SEEN: "seen",
  UNREAD: "unread",
  SETTLED: "settled",
} as const;

type AskMarkKind = (typeof ASK_MARK)[keyof typeof ASK_MARK];

const READ_KEPT = sql`greatest(${threadRead.readThrough}, excluded.read_through)`;

function askMarkMoves(mark: AskMarkKind, unreadThrough: Date | null) {
  switch (mark) {
    case ASK_MARK.SEEN:
      return { readThrough: READ_KEPT };
    case ASK_MARK.READ:
      return { readThrough: READ_KEPT, markedUnread: false };
    case ASK_MARK.SETTLED:
      return { readThrough: READ_KEPT, markedUnread: false, doneThrough: DONE_KEPT };
    case ASK_MARK.UNREAD:
      return unreadThrough === null
        ? { markedUnread: true }
        : { readThrough: sql`excluded.read_through`, markedUnread: true };
  }
}

const moveAskMark = SqlSchema.void({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    itemId: Schema.String,
    mark: Schema.Literals(Object.values(ASK_MARK)),
    unreadThrough: Schema.NullOr(Schema.Date),
  }),
  execute: ({ db, itemId, mark, unreadThrough }) => {
    const unread = mark === ASK_MARK.UNREAD;
    const askedAt = sql<Date>`${chatColumns.createdAt}`;
    const through = sql<Date>`${unreadThrough?.toISOString() ?? null}::timestamptz`;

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
                threadId: sql<string>`coalesce(${chatColumns.threadRoot}, ${chatColumns.id})`.as(
                  threadRead.threadId.name,
                ),
                readThrough: (unread ? through : askedAt).as(threadRead.readThrough.name),
                markedUnread: sql<boolean>`${unread}::boolean`.as(threadRead.markedUnread.name),
                doneThrough: (mark === ASK_MARK.SETTLED
                  ? askedAt
                  : sql<Date>`null::timestamptz`
                ).as(threadRead.doneThrough.name),
              },
              eq(inboxItem.id, itemId),
            )
            .innerJoin(
              inboxMessage,
              and(eq(chatColumns.agentId, inboxItem.agentId), eq(chatColumns.id, inboxItem.key)),
            ),
        )
        .onConflictDoUpdate({ target: THREAD_KEY, set: askMarkMoves(mark, unreadThrough) }),
    );
  },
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

export function markAskInThread(
  db: MemberDatabase,
  itemId: string,
  mark: AskMarkKind,
  unreadThrough: Date | null = null,
): AgentStoreEffect<void> {
  return moveAskMark({ db, itemId, mark, unreadThrough });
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
