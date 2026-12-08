import { and, asc, desc, eq, isNotNull, isNull, lte, min, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { CURRENT_TXID, TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { LATER_SUBJECT } from "../later-vocabulary.js";
import { laterItem } from "../schemas/later-item.js";
import { InstantColumnSchema } from "./columns.js";

type LaterItemsEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface LaterSubject {
  readonly kind: typeof LATER_SUBJECT.MESSAGE;
  readonly messageId: string;
}

const LaterItemRowSchema = Schema.Struct({
  id: Schema.String,
  subjectKind: Schema.Literals(Object.values(LATER_SUBJECT)),
  messageId: Schema.NullOr(Schema.String),
  savedAt: InstantColumnSchema,
  remindAt: Schema.NullOr(InstantColumnSchema),
  completedAt: Schema.NullOr(InstantColumnSchema),
  notifiedAt: Schema.NullOr(InstantColumnSchema),
});

export type LaterItem = typeof LaterItemRowSchema.Type;

export interface LaterItemPut {
  readonly id: string;
  readonly txid: string;
}

export interface LaterItemsTaken {
  readonly items: readonly LaterItem[];
  readonly txid?: string | undefined;
}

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

const OwnRowSchema = Schema.Struct({ userId: Schema.String, id: Schema.String });

const upsertMessageItem = SqlSchema.findOne({
  Request: Schema.Struct({
    userId: Schema.String,
    messageId: Schema.String,
    remindAt: Schema.NullOr(Schema.Date),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ userId, messageId, remindAt, now }) =>
    Database.use((db) =>
      db
        .insert(laterItem)
        .values({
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
  Request: Schema.Struct({ ...OwnRowSchema.fields, remindAt: Schema.NullOr(Schema.Date) }),
  Result: TxidRowSchema,
  execute: ({ userId, id, remindAt }) =>
    Database.use((db) =>
      db
        .update(laterItem)
        .set({ remindAt, notifiedAt: null })
        .where(and(eq(laterItem.userId, userId), eq(laterItem.id, id)))
        .returning(TXID_RETURNING),
    ),
});

const updateCompletedAt = SqlSchema.findAll({
  Request: Schema.Struct({ ...OwnRowSchema.fields, completedAt: Schema.NullOr(Schema.Date) }),
  Result: TxidRowSchema,
  execute: ({ userId, id, completedAt }) =>
    Database.use((db) =>
      db
        .update(laterItem)
        .set({ completedAt })
        .where(and(eq(laterItem.userId, userId), eq(laterItem.id, id)))
        .returning(TXID_RETURNING),
    ),
});

const deleteOwnItem = SqlSchema.findAll({
  Request: OwnRowSchema,
  Result: TxidRowSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(laterItem)
        .where(and(eq(laterItem.userId, userId), eq(laterItem.id, id)))
        .returning(TXID_RETURNING),
    ),
});

const findOwnItems = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String }),
  Result: LaterItemRowSchema,
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select(LATER_ITEM_COLUMNS)
        .from(laterItem)
        .where(eq(laterItem.userId, userId))
        .orderBy(asc(laterItem.remindAt), desc(laterItem.savedAt), asc(laterItem.id)),
    ),
});

const markDueNotified = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, now: Schema.Date }),
  Result: Schema.Struct({ ...LaterItemRowSchema.fields, txid: Schema.String }),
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

const txidOf = (rows: ReadonlyArray<{ readonly txid: string }>) => rows[0]?.txid;

export function putLaterItem(
  userId: string,
  subject: LaterSubject,
  remindAt: Date | null,
): LaterItemsEffect<LaterItemPut> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    upsertMessageItem({ userId, messageId: subject.messageId, remindAt, now }).pipe(
      Effect.catchTag("NoSuchElementError", Effect.die),
    ),
  );
}

export function remindLaterItem(
  userId: string,
  id: string,
  remindAt: Date | null,
): LaterItemsEffect<string | undefined> {
  return Effect.map(updateRemindAt({ userId, id, remindAt }), txidOf);
}

export function completeLaterItem(
  userId: string,
  id: string,
): LaterItemsEffect<string | undefined> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(updateCompletedAt({ userId, id, completedAt: now }), txidOf),
  );
}

export function uncompleteLaterItem(
  userId: string,
  id: string,
): LaterItemsEffect<string | undefined> {
  return Effect.map(updateCompletedAt({ userId, id, completedAt: null }), txidOf);
}

export function removeLaterItem(userId: string, id: string): LaterItemsEffect<string | undefined> {
  return Effect.map(deleteOwnItem({ userId, id }), txidOf);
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

export function nextLaterReminder(userId: string): LaterItemsEffect<Date | null> {
  return Effect.map(findNextReminder({ userId }), (row) =>
    Option.match(row, { onNone: () => null, onSome: ({ remindAt }) => remindAt }),
  );
}
