import {
  Database,
  type DatabaseServices,
  queryBuilder,
  type StoreFailure,
} from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { TXID_RETURNING, TxidRowSchema } from "@repo/database/core/txid";
import { LATER_SUBJECT } from "@repo/database/later-vocabulary";
import { transactionArmingDueChecks } from "@repo/database/models/due-checks";
import { completeLaterItemsOn, putLaterItem } from "@repo/database/models/later-items";
import { writeReceiptKept } from "@repo/database/models/write-receipts";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { laterItem } from "@repo/database/schemas/later-item";
import { and, eq, exists, inArray, isNotNull, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

type LaterRemindersEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const REMINDED = alias(laterItem, "reminded");

const REMINDED_MESSAGE = alias(inboxMessage, "reminded_message");

export interface ThreadMessageColumns {
  readonly id: AnyPgColumn;
  readonly itemId: AnyPgColumn;
  readonly agentId: AnyPgColumn;
  readonly chatId: AnyPgColumn;
  readonly threadRoot: AnyPgColumn;
}

export type ThreadMessages = (message: ThreadMessageColumns) => SQL | undefined;

export interface ReminderColumns {
  readonly remindAt: SQL<Date | null>;
  readonly remindAtMillis: SQL<number | null>;
  readonly messageId: SQL<string | null>;
  readonly chatId: SQL<string | null>;
  readonly setAside: SQL<boolean>;
}

const OPEN = and(isNotNull(REMINDED.remindAt), isNull(REMINDED.completedAt));

const OPEN_ASKED = alias(inboxItem, "open_asked");

function isOpenAsk(messageId: AnyPgColumn): SQL {
  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(OPEN_ASKED)
      .where(eq(OPEN_ASKED.openAskMessageId, messageId)),
  );
}

const UNTIMED = and(isNull(REMINDED.remindAt), isNull(REMINDED.completedAt));

const SET_ASIDE = and(UNTIMED, isOpenAsk(REMINDED.messageId));

function setAsideOf(readerId: string, thread: ThreadMessages): SQL<boolean> {
  return sql<boolean>`exists (${queryBuilder
    .select({ one: sql`1` })
    .from(REMINDED)
    .innerJoin(REMINDED_MESSAGE, eq(REMINDED_MESSAGE.id, REMINDED.messageId))
    .where(and(eq(REMINDED.userId, readerId), SET_ASIDE, thread(REMINDED_MESSAGE)))})`;
}

function earliestOf(readerId: string, thread: ThreadMessages, column: SQL): SQL {
  return sql`(${queryBuilder
    .select({ value: column })
    .from(REMINDED)
    .innerJoin(REMINDED_MESSAGE, eq(REMINDED_MESSAGE.id, REMINDED.messageId))
    .where(and(eq(REMINDED.userId, readerId), OPEN, thread(REMINDED_MESSAGE)))
    .orderBy(REMINDED.remindAt, REMINDED_MESSAGE.seq)
    .limit(1)})`;
}

export function laterReminderOf(readerId: string, thread: ThreadMessages): ReminderColumns {
  const remindAt = sql<Date | null>`${earliestOf(readerId, thread, sql`${REMINDED.remindAt}`)}`;

  return {
    remindAt,
    remindAtMillis: sql<number | null>`floor(extract(epoch from ${remindAt}) * 1000)::float8`,
    messageId: sql<
      string | null
    >`${earliestOf(readerId, thread, sql`${REMINDED_MESSAGE.id}::text`)}`,
    chatId: sql<string | null>`${earliestOf(readerId, thread, sql`${REMINDED_MESSAGE.chatId}`)}`,
    setAside: setAsideOf(readerId, thread),
  };
}

function earliestIn(column: SQL): SQL {
  return sql`(array_agg(${column} order by ${REMINDED.remindAt}, ${REMINDED_MESSAGE.seq}) filter (where ${OPEN}))[1]`;
}

export function laterReminderRow(readerId: string, thread: ThreadMessages): SQL {
  return sql`${queryBuilder
    .select({
      remindAt: earliestIn(sql`${REMINDED.remindAt}`).as("remind_at"),
      messageId: earliestIn(sql`${REMINDED_MESSAGE.id}::text`).as("message_id"),
      setAside: sql`coalesce(bool_or(${and(UNTIMED, isNotNull(OPEN_ASKED.id))}), false)`.as(
        "set_aside",
      ),
    })
    .from(REMINDED)
    .innerJoin(REMINDED_MESSAGE, eq(REMINDED_MESSAGE.id, REMINDED.messageId))
    .leftJoin(
      OPEN_ASKED,
      and(
        eq(OPEN_ASKED.id, REMINDED_MESSAGE.itemId),
        eq(OPEN_ASKED.openAskMessageId, REMINDED_MESSAGE.id),
      ),
    )
    .where(and(eq(REMINDED.userId, readerId), thread(REMINDED_MESSAGE)))}`;
}

function threadMessageIds(thread: ThreadMessages) {
  return Database.use((db) =>
    db.select({ id: inboxMessage.id }).from(inboxMessage).where(thread(inboxMessage)),
  );
}

const ThreadRequestSchema = Schema.Struct({
  userId: Schema.String,
  messageIds: Schema.Array(Schema.String),
  kept: Schema.NullOr(Schema.String),
  dueAt: Schema.NullOr(Schema.Date),
  now: Schema.Date,
});

const endOpenReminders = SqlSchema.findAll({
  Request: ThreadRequestSchema,
  Result: TxidRowSchema,
  execute: ({ userId, messageIds, kept, dueAt, now }) =>
    Database.use((db) =>
      db
        .update(laterItem)
        .set({ remindAt: null, notifiedAt: null, completedAt: now })
        .where(
          and(
            eq(laterItem.userId, userId),
            inArray(laterItem.messageId, [...messageIds]),
            isNull(laterItem.completedAt),
            or(isNotNull(laterItem.remindAt), isOpenAsk(laterItem.messageId)),
            kept === null ? undefined : ne(laterItem.messageId, kept),
            dueAt === null ? undefined : eq(laterItem.remindAt, dueAt),
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const txidOf = (rows: ReadonlyArray<{ readonly txid: string }>) => rows[0]?.txid;

function clearedAmong(
  userId: string,
  thread: ThreadMessages,
  kept: string | null,
  dueAt: Date | null,
): LaterRemindersEffect<string | undefined> {
  return Effect.gen(function* () {
    const messages = yield* threadMessageIds(thread);

    if (messages.length === 0) return undefined;
    const now = yield* DateTime.nowAsDate;
    const messageIds = messages.map((message) => message.id);

    return txidOf(yield* endOpenReminders({ userId, messageIds, kept, dueAt, now }));
  });
}

export function finishSettledAsksLater(
  asks: ReadonlyArray<{ readonly id: string }>,
): LaterRemindersEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => completeLaterItemsOn(asks, now));
}

export function clearThreadReminders(
  userId: string,
  thread: ThreadMessages,
  dueAt: Date | null,
): LaterRemindersEffect<string | undefined> {
  return transactionArmingDueChecks(
    Effect.tap(clearedAmong(userId, thread, null, dueAt), () => writeReceiptKept),
  );
}

export function remindThreadMessage(
  userId: string,
  thread: ThreadMessages,
  messageId: string,
  until: Date,
): LaterRemindersEffect<string> {
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      yield* clearedAmong(userId, thread, messageId, null);

      const put = yield* putLaterItem(
        yield* memberDb(userId),
        { kind: LATER_SUBJECT.MESSAGE, messageId },
        until,
      );

      yield* writeReceiptKept;

      return put.txid;
    }),
  );
}

export function messageInThread(
  thread: ThreadMessages,
  picked: (message: ThreadMessageColumns) => SQL | undefined,
): LaterRemindersEffect<Option.Option<string>> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ id: inboxMessage.id })
        .from(inboxMessage)
        .where(and(thread(inboxMessage), picked(inboxMessage)))
        .orderBy(inboxMessage.seq)
        .limit(1),
    ),
    ([first]) => Option.fromNullishOr(first?.id),
  );
}
