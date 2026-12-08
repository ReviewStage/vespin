import {
  Database,
  type DatabaseServices,
  queryBuilder,
  type StoreFailure,
} from "@repo/database/core/query";
import { TXID_RETURNING, TxidRowSchema } from "@repo/database/core/txid";
import { LATER_SUBJECT } from "@repo/database/later-vocabulary";
import { transactionArmingDueChecks } from "@repo/database/models/due-checks";
import { putLaterItem } from "@repo/database/models/later-items";
import { writeReceiptKept } from "@repo/database/models/write-receipts";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { laterItem } from "@repo/database/schemas/later-item";
import { and, eq, inArray, isNotNull, isNull, ne, type SQL, sql } from "drizzle-orm";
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

const SET_ASIDE = and(isNull(REMINDED.remindAt), isNull(REMINDED.completedAt));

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
            isNotNull(laterItem.remindAt),
            isNull(laterItem.completedAt),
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

const completeOnMessages = SqlSchema.findAll({
  Request: Schema.Struct({ messageIds: Schema.Array(Schema.String), now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ messageIds, now }) =>
    Database.use((db) =>
      db
        .update(laterItem)
        .set({ remindAt: null, notifiedAt: null, completedAt: now })
        .where(and(inArray(laterItem.messageId, [...messageIds]), isNull(laterItem.completedAt)))
        .returning(TXID_RETURNING),
    ),
});

export function finishSettledAsksLater(
  asks: ReadonlyArray<{ readonly id: string }>,
): LaterRemindersEffect<void> {
  if (asks.length === 0) return Effect.void;

  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.asVoid(completeOnMessages({ messageIds: asks.map((ask) => ask.id), now })),
  );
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
      const put = yield* putLaterItem(userId, { kind: LATER_SUBJECT.MESSAGE, messageId }, until);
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
