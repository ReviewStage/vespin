/**
 * thread-reads.ts -- a member's read marks on single threads: how far they read each, whether they marked it unread, and its reminder.
 *
 * A Manager's chat is read as a whole (`agent-chat-reads.ts`); a mark here
 * is one thread's beside it (`schemas/thread-read.ts`), named by its agent,
 * its kind (`THREAD_KIND`), and its id within that agent, a Manager chat
 * thread's root message id. The writes mirror the whole chat's: opening the
 * thread (`markThreadRead`) moves its instant forward, never back, and takes
 * a mark by hand back; leaving it (`markThreadSeen`) moves the instant
 * alone; Mark unread (`markThreadUnread`) is the one write that moves the
 * instant back, to just before the reply it was asked from, and marks the
 * thread unread by hand until it is opened again. A reminder
 * (`remindThread`, `clearThreadReminder`) means what an Inbox item's does
 * (`inbox-item-read.ts`), and setting or clearing one leaves whether the
 * thread is read alone. A member keeps one reminder on a thread, set on
 * one of its messages or on the thread as a whole: setting it again, on
 * another message or on none, moves it there. Every write moves the member's own mark alone and
 * answers its transaction id, for a client following the rows live.
 *
 * A thread with no mark of its own reads through the member's mark of the
 * whole chat (`agent_read`), so the threads that stood before marks were
 * kept read as the chat did. `readThreadMarks` answers that fallback
 * already applied: its `readThrough` is the thread's own instant where the
 * member looked at it on its own, else their instant of the whole chat, and
 * null where they never looked at either, which reads, as the chat does,
 * through the agent's start. Callers gate which agents a member may read;
 * this module keys every read and write by the member alone.
 */

import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { agentRead } from "../schemas/agent-read.js";
import { threadRead } from "../schemas/thread-read.js";
import { THREAD_KIND, type ThreadKind } from "../thread-read-vocabulary.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { InstantColumnSchema } from "./columns.js";

/** One thread, by its agent, its kind, and its id within that agent. */
export interface ThreadRef {
  readonly agentId: string;
  readonly kind: ThreadKind;
  readonly threadId: string;
}

/** A member's reading of one thread, its fallback to the whole chat applied. */
export interface ThreadReadMark {
  readonly agentId: string;
  readonly threadId: string;
  /** The thread's own instant where the member looked at it on its own, else their instant of the whole chat; null where they never looked at either, which reads through the agent's start. */
  readonly readThrough: Date | null;
  /** Whether the member marked the thread unread and has not opened it since. */
  readonly markedUnread: boolean;
  /** When the member's reminder on the thread comes due; null where they set none. */
  readonly remindAt: Date | null;
  /** The thread's last change as it stood when the reminder was set: a later change ends it early. Null where `remindAt` is. */
  readonly remindThrough: Date | null;
  /** The message of the thread the reminder was set on; null where it was set on the thread as a whole, and where `remindAt` is. */
  readonly remindMessageId: string | null;
}

const ThreadKindSchema = Schema.Literals(Object.values(THREAD_KIND));

const ThreadRequestSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  kind: ThreadKindSchema,
  threadId: Schema.String,
});

/** The member's mark of the thread's key, as every write's conflict names it. */
const THREAD_KEY = [
  threadRead.userId,
  threadRead.agentId,
  threadRead.threadKind,
  threadRead.threadId,
];

/** The member's mark of the thread moved forward to `now`, never back, and their mark by hand taken back where `opened`. */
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
            // Note that a look never moves the mark back, as one a slower window sent after a newer look would; `greatest` skips a null.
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

const findChatMarks = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({ agentId: Schema.String, readThrough: InstantColumnSchema }),
  execute: ({ userId, agentIds }) =>
    Database.use((db) =>
      db
        .select({ agentId: agentRead.agentId, readThrough: agentRead.readThrough })
        .from(agentRead)
        .where(and(eq(agentRead.userId, userId), inArray(agentRead.agentId, [...agentIds]))),
    ),
});

/** Rows keyed by agent, then by thread, since a thread's id is unique within its agent alone. */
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

/** The transaction id a write answered, or none where it changed no row. */
const txidOf = (rows: ReadonlyArray<{ readonly txid: string }>) => rows[0]?.txid;

/** The request every write of one thread's mark sends. */
const threadRequest = (userId: string, thread: ThreadRef) => ({
  userId,
  agentId: thread.agentId,
  kind: thread.kind,
  threadId: thread.threadId,
});

/** The member's mark of the thread read through `now`, never moved back, and their mark by hand taken back, as opening the thread does; the write's transaction id. */
export function markThreadRead(
  userId: string,
  thread: ThreadRef,
  now: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markLooked({ ...threadRequest(userId, thread), now, opened: true }), txidOf);
}

/** The member's mark of the thread read through `now`, never moved back, their mark by hand left standing, as leaving the thread does; the write's transaction id. */
export function markThreadSeen(
  userId: string,
  thread: ThreadRef,
  now: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markLooked({ ...threadRequest(userId, thread), now, opened: false }), txidOf);
}

/** The member's mark of the thread moved to `through`, back or forward, and marked unread by hand until they open it again, as Mark unread from a reply asks; the member's other threads are left as they stand. The write's transaction id. */
export function markThreadUnread(
  userId: string,
  thread: ThreadRef,
  through: Date,
): AgentStoreEffect<string | undefined> {
  return Effect.map(markUnread({ ...threadRequest(userId, thread), through }), txidOf);
}

/**
 * The member reminded of the thread at `at`, unless it changes after
 * `through`, its last change as it stands now, on its message `messageId`,
 * or on the thread as a whole where that is null; a reminder already
 * standing on the thread moves to it. Whether it is read is left alone.
 * The write's transaction id.
 */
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

/** The member's reminder on the thread canceled, whether it is read left alone; the write's transaction id, or none where no reminder stood. */
export function clearThreadReminder(
  userId: string,
  thread: ThreadRef,
): AgentStoreEffect<string | undefined> {
  return Effect.map(clearReminder(threadRequest(userId, thread)), txidOf);
}

/**
 * The member's reading of each thread asked of one kind, in the order asked,
 * with the fallback to their mark of the whole chat applied (the module's
 * header says how); a thread they never marked answers no flag and no
 * reminder. Only the member's own marks are read.
 */
export function readThreadMarks(
  userId: string,
  kind: ThreadKind,
  threads: ReadonlyArray<Omit<ThreadRef, "kind">>,
): AgentStoreEffect<readonly ThreadReadMark[]> {
  if (threads.length === 0) return Effect.succeed([]);

  const agentIds = [...new Set(threads.map((thread) => thread.agentId))];
  const threadIds = [...new Set(threads.map((thread) => thread.threadId))];

  return Effect.map(
    Effect.all([
      findThreadMarks({ userId, kind, agentIds, threadIds }),
      findChatMarks({ userId, agentIds }),
    ]),
    ([threadRows, chatRows]) => {
      const marks = byAgentThenThread(threadRows);
      const chats = new Map(chatRows.map((row) => [row.agentId, row.readThrough]));

      return threads.map(({ agentId, threadId }) => {
        const own = marks.get(agentId)?.get(threadId);

        return {
          agentId,
          threadId,
          readThrough: own?.readThrough ?? chats.get(agentId) ?? null,
          markedUnread: own?.markedUnread ?? false,
          remindAt: own?.remindAt ?? null,
          remindThrough: own?.remindThrough ?? null,
          remindMessageId: own?.remindMessageId ?? null,
        };
      });
    },
  );
}
