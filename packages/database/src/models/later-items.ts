import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, min, or, sql } from "drizzle-orm";
import { Clock, DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { CURRENT_TXID, TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { LATER_SUBJECT } from "../later-vocabulary.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { laterItem } from "../schemas/later-item.js";
import { InstantColumnSchema } from "./columns.js";
import { armDueCheck, DUE_CHECK_KIND, transactionArmingDueChecks } from "./due-checks.js";

type LaterItemsEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface LaterSubject {
  readonly kind: typeof LATER_SUBJECT.MESSAGE;
  readonly messageId: string;
}

export type LaterItem = RowOf<typeof findOwnItems>;

export interface LaterItemPut {
  readonly id: string;
  readonly txid: string;
}

export interface OverdueLaterReminder {
  readonly userId: string;
  readonly dueAt: Date;
}

const LaterMessageSchema = Schema.Struct({
  text: Schema.String,
  itemId: Schema.NullOr(Schema.String),
  agentId: Schema.NullOr(Schema.String),
  chatId: Schema.NullOr(Schema.String),
});

export type LaterMessage = typeof LaterMessageSchema.Type;

export interface LaterItemsTaken {
  readonly items: readonly LaterItem[];
  readonly txid?: string | undefined;
}

const LaterItemHolderSchema = Schema.Struct({
  userId: Schema.String,
  messageId: Schema.NullOr(Schema.String),
});

export type LaterItemHolder = typeof LaterItemHolderSchema.Type;

const LATER_ITEM_COLUMNS = {
  id: laterItem.id,
  subjectKind: laterItem.subjectKind,
  messageId: laterItem.messageId,
  savedAt: laterItem.savedAt,
  remindAt: laterItem.remindAt,
  completedAt: laterItem.completedAt,
  notifiedAt: laterItem.notifiedAt,
};

const MESSAGE_SUBJECT_KEY = {
  target: [laterItem.messageId, laterItem.userId],
  targetWhere: isNotNull(laterItem.messageId),
};

const PENDING = and(
  isNotNull(laterItem.remindAt),
  isNull(laterItem.completedAt),
  isNull(laterItem.notifiedAt),
);

const ReachedRowSchema = Schema.Struct({ db: MemberDatabaseSchema, id: Schema.String });

const OwnRowSchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

const upsertMessageItem = SqlSchema.findOne({
  Request: Schema.Struct({
    id: Schema.UndefinedOr(Schema.String),
    userId: Schema.String,
    messageId: Schema.String,
    remindAt: Schema.NullOr(Schema.Date),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ id, userId, messageId, remindAt, now }) =>
    Database.use((db) =>
      db
        .insert(laterItem)
        .values({
          id,
          userId,
          subjectKind: LATER_SUBJECT.MESSAGE,
          messageId,
          savedAt: now,
          remindAt,
        })
        .onConflictDoUpdate({
          ...MESSAGE_SUBJECT_KEY,
          set: { remindAt: sql`excluded.remind_at`, completedAt: null, notifiedAt: null },
        })
        .returning({ id: laterItem.id, txid: CURRENT_TXID }),
    ),
});

const updateRemindAt = SqlSchema.findAll({
  Request: Schema.Struct({ ...ReachedRowSchema.fields, remindAt: Schema.NullOr(Schema.Date) }),
  Result: TxidRowSchema,
  execute: ({ db, id, remindAt }) =>
    db
      .updateLaterItems({ remindAt, notifiedAt: null }, eq(laterItem.id, id))
      .returning(TXID_RETURNING),
});

const updateCompletedAt = SqlSchema.findAll({
  Request: Schema.Struct({ ...ReachedRowSchema.fields, completedAt: Schema.NullOr(Schema.Date) }),
  Result: TxidRowSchema,
  execute: ({ db, id, completedAt }) =>
    db.updateLaterItems({ completedAt }, eq(laterItem.id, id)).returning(TXID_RETURNING),
});

const completeOnMessages = SqlSchema.void({
  Request: Schema.Struct({ messageIds: Schema.Array(Schema.String), now: Schema.Date }),
  execute: ({ messageIds, now }) =>
    Database.use((db) =>
      db
        .update(laterItem)
        .set({ remindAt: null, notifiedAt: null, completedAt: now })
        .where(and(inArray(laterItem.messageId, [...messageIds]), isNull(laterItem.completedAt))),
    ),
});

export const completeDueInThread = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    threadRoot: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ userId, agentId, threadRoot, now }) =>
    Database.use((db) =>
      db
        .update(laterItem)
        .set({ remindAt: null, notifiedAt: null, completedAt: now })
        .where(
          and(
            eq(laterItem.userId, userId),
            isNull(laterItem.completedAt),
            lte(laterItem.remindAt, now),
            inArray(
              laterItem.messageId,
              db
                .select({ id: inboxMessage.id })
                .from(inboxMessage)
                .where(
                  and(
                    eq(inboxMessage.agentId, agentId),
                    or(
                      eq(inboxMessage.chatId, threadRoot),
                      eq(inboxMessage.threadRoot, threadRoot),
                    ),
                  ),
                ),
            ),
          ),
        ),
    ),
});

const deleteOwnItem = SqlSchema.findAll({
  Request: ReachedRowSchema,
  Result: TxidRowSchema,
  execute: ({ db, id }) => db.deleteLaterItems(eq(laterItem.id, id)).returning(TXID_RETURNING),
});

const findOwnItems = findRows({
  Request: Schema.Struct({ userId: Schema.String }),
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select(LATER_ITEM_COLUMNS)
        .from(laterItem)
        .where(eq(laterItem.userId, userId))
        .orderBy(asc(laterItem.remindAt), desc(laterItem.savedAt), asc(laterItem.id)),
    ),
});

const findNotifiedItem = findRowOption({
  Request: OwnRowSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select(LATER_ITEM_COLUMNS)
        .from(laterItem)
        .where(
          and(
            eq(laterItem.userId, userId),
            eq(laterItem.id, id),
            isNull(laterItem.completedAt),
            isNotNull(laterItem.notifiedAt),
          ),
        ),
    ),
});

const findItemHolder = SqlSchema.findOneOption({
  Request: Schema.Struct({ id: Schema.String }),
  Result: LaterItemHolderSchema,
  execute: ({ id }) =>
    Database.use((db) =>
      db
        .select({ userId: laterItem.userId, messageId: laterItem.messageId })
        .from(laterItem)
        .where(eq(laterItem.id, id)),
    ),
});

const markDueNotified = findRows({
  Request: Schema.Struct({ userId: Schema.String, now: Schema.Date }),
  execute: ({ userId, now }) =>
    Database.use((db) =>
      db
        .update(laterItem)
        .set({ notifiedAt: now })
        .where(and(eq(laterItem.userId, userId), PENDING, lte(laterItem.remindAt, now)))
        .returning({ ...LATER_ITEM_COLUMNS, txid: CURRENT_TXID }),
    ),
});

const findNextReminder = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String }),
  Result: Schema.Struct({ remindAt: Schema.NullOr(InstantColumnSchema) }),
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select({ remindAt: min(laterItem.remindAt) })
        .from(laterItem)
        .where(and(eq(laterItem.userId, userId), PENDING)),
    ),
});

const findOverdueReminders = SqlSchema.findAll({
  Request: Schema.Struct({ before: Schema.Date, limit: Schema.Number }),
  Result: Schema.Struct({ userId: Schema.String, dueAt: InstantColumnSchema }),
  execute: ({ before, limit }) =>
    Database.use((db) =>
      db
        .select({ userId: laterItem.userId, dueAt: min(laterItem.remindAt) })
        .from(laterItem)
        .where(and(PENDING, lte(laterItem.remindAt, before)))
        .groupBy(laterItem.userId)
        .orderBy(asc(min(laterItem.remindAt)))
        .limit(limit),
    ),
});

const findMessage = SqlSchema.findOneOption({
  Request: Schema.Struct({ messageId: Schema.String }),
  Result: LaterMessageSchema,
  execute: ({ messageId }) =>
    Database.use((db) =>
      db
        .select({
          text: inboxMessage.text,
          itemId: inboxMessage.itemId,
          agentId: inboxMessage.agentId,
          chatId: inboxMessage.chatId,
        })
        .from(inboxMessage)
        .where(eq(inboxMessage.id, messageId)),
    ),
});

const txidOf = (rows: ReadonlyArray<{ readonly txid: string }>) => rows[0]?.txid;

export const nextLaterReminder = (userId: string): LaterItemsEffect<Date | null> =>
  Effect.map(findNextReminder({ userId }), (row) =>
    Option.match(row, { onNone: () => null, onSome: ({ remindAt }) => remindAt }),
  );

function armingNextReminder<A>(userId: string, write: LaterItemsEffect<A>): LaterItemsEffect<A> {
  return transactionArmingDueChecks(
    Effect.tap(write, () =>
      Effect.gen(function* () {
        const next = yield* nextLaterReminder(userId);

        if (next === null) return;
        const dueAt = Math.max(next.getTime(), yield* Clock.currentTimeMillis);
        yield* armDueCheck({ kind: DUE_CHECK_KIND.LATER_REMINDER, id: userId, dueAt });
      }),
    ),
  );
}

export function putLaterItem(
  db: MemberDatabase,
  subject: LaterSubject,
  remindAt: Date | null,
  id?: string,
): LaterItemsEffect<LaterItemPut> {
  return armingNextReminder(
    db.userId,
    Effect.flatMap(DateTime.nowAsDate, (now) =>
      upsertMessageItem({
        id,
        userId: db.userId,
        messageId: subject.messageId,
        remindAt,
        now,
      }).pipe(Effect.catchTag("NoSuchElementError", Effect.die)),
    ),
  );
}

export function remindLaterItem(
  db: MemberDatabase,
  id: string,
  remindAt: Date | null,
): LaterItemsEffect<string | undefined> {
  return armingNextReminder(db.userId, Effect.map(updateRemindAt({ db, id, remindAt }), txidOf));
}

export function completeLaterItem(
  db: MemberDatabase,
  id: string,
): LaterItemsEffect<string | undefined> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(updateCompletedAt({ db, id, completedAt: now }), txidOf),
  );
}

export function uncompleteLaterItem(
  db: MemberDatabase,
  id: string,
): LaterItemsEffect<string | undefined> {
  return armingNextReminder(
    db.userId,
    Effect.map(updateCompletedAt({ db, id, completedAt: null }), txidOf),
  );
}

export function removeLaterItem(
  db: MemberDatabase,
  id: string,
): LaterItemsEffect<string | undefined> {
  return Effect.map(deleteOwnItem({ db, id }), txidOf);
}

export function completeLaterItemsOn(
  messages: ReadonlyArray<{ readonly id: string }>,
  now: Date,
): LaterItemsEffect<void> {
  if (messages.length === 0) return Effect.void;

  return completeOnMessages({ messageIds: messages.map((message) => message.id), now });
}

export function listLaterItems(userId: string): LaterItemsEffect<readonly LaterItem[]> {
  return findOwnItems({ userId });
}

export function takeDueLaterItems(userId: string): LaterItemsEffect<LaterItemsTaken> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(markDueNotified({ userId, now }), (rows) => ({
      items: rows.map(({ txid: _txid, ...item }) => item),
      txid: txidOf(rows),
    })),
  );
}

export function readNotifiedLaterItem(
  userId: string,
  id: string,
): LaterItemsEffect<Option.Option<LaterItem>> {
  return findNotifiedItem({ userId, id });
}

export function readOverdueLaterReminders(
  before: Date,
  limit: number,
): LaterItemsEffect<readonly OverdueLaterReminder[]> {
  return findOverdueReminders({ before, limit });
}

export function readLaterMessage(messageId: string): LaterItemsEffect<Option.Option<LaterMessage>> {
  return findMessage({ messageId });
}

export function readLaterItemHolder(id: string): LaterItemsEffect<Option.Option<LaterItemHolder>> {
  return findItemHolder({ id });
}
