import { and, eq, gt, inArray, lt, notExists, sql } from "drizzle-orm";
import { DateTime, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { heldPush } from "../schemas/held-push.js";
import { memberPresence } from "../schemas/presence.js";

type HeldPushEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const TakenHoldSchema = Schema.Struct({
  userId: Schema.String,
  inboxItemId: Schema.NullOr(Schema.String),
  agentId: Schema.NullOr(Schema.String),
  turnId: Schema.NullOr(Schema.String),
  laterItemId: Schema.NullOr(Schema.String),
  heldAt: Schema.Date,
  lastActiveAt: Schema.NullOr(Schema.Date),
});

export type TakenHold = typeof TakenHoldSchema.Type;

const OverdueHolderSchema = Schema.Struct({ userId: Schema.String, dueAt: Schema.Date });

export type OverdueHolder = typeof OverdueHolderSchema.Type;

const upsertThreadHold = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, itemId: Schema.String, now: Schema.Date }),
  execute: ({ userId, itemId, now }) =>
    Database.use((db) =>
      db
        .insert(heldPush)
        .values({ userId, inboxItemId: itemId, heldAt: now })
        .onConflictDoUpdate({
          target: [heldPush.userId, heldPush.inboxItemId],
          set: { heldAt: now },
        }),
    ),
});

const upsertTurnHold = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    turnId: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ userId, agentId, turnId, now }) =>
    Database.use((db) =>
      db
        .insert(heldPush)
        .values({ userId, agentId, turnId, heldAt: now })
        .onConflictDoUpdate({
          target: [heldPush.userId, heldPush.agentId],
          set: { turnId, heldAt: now },
        }),
    ),
});

const upsertReminderHold = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, laterItemId: Schema.String, now: Schema.Date }),
  execute: ({ userId, laterItemId, now }) =>
    Database.use((db) =>
      db
        .insert(heldPush)
        .values({ userId, laterItemId, heldAt: now })
        .onConflictDoUpdate({
          target: [heldPush.userId, heldPush.laterItemId],
          set: { heldAt: now },
        }),
    ),
});

const deleteAbsentHolds = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.NullOr(Schema.String),
    activeSince: Schema.Date,
    limit: Schema.Number,
  }),
  Result: TakenHoldSchema,
  execute: ({ userId, activeSince, limit }) =>
    Database.use((db) =>
      db
        .delete(heldPush)
        .where(
          inArray(
            heldPush.id,
            queryBuilder
              .select({ id: heldPush.id })
              .from(heldPush)
              .where(
                and(
                  userId === null ? undefined : eq(heldPush.userId, userId),
                  notExists(
                    queryBuilder
                      .select({ one: memberPresence.userId })
                      .from(memberPresence)
                      .where(
                        and(
                          eq(memberPresence.userId, heldPush.userId),
                          gt(memberPresence.lastActiveAt, activeSince),
                        ),
                      ),
                  ),
                ),
              )
              .limit(limit)
              .for("update", { skipLocked: true }),
          ),
        )
        .returning({
          userId: heldPush.userId,
          inboxItemId: heldPush.inboxItemId,
          agentId: heldPush.agentId,
          turnId: heldPush.turnId,
          laterItemId: heldPush.laterItemId,
          heldAt: heldPush.heldAt,
          lastActiveAt: sql<Date | null>`(${queryBuilder
            .select({ lastActiveAt: memberPresence.lastActiveAt })
            .from(memberPresence)
            .where(eq(memberPresence.userId, heldPush.userId))})`.mapWith(
            memberPresence.lastActiveAt,
          ),
        }),
    ),
});

const findOverdueHolders = SqlSchema.findAll({
  Request: Schema.Struct({ dueBefore: Schema.Date, windowMs: Schema.Number, limit: Schema.Number }),
  Result: OverdueHolderSchema,
  execute: ({ dueBefore, windowMs, limit }) =>
    Database.use((db) => {
      const due = sql<Date>`min(greatest(${heldPush.heldAt}, ${memberPresence.lastActiveAt} + ${windowMs}::integer * interval '1 millisecond'))`;

      return db
        .select({ userId: heldPush.userId, dueAt: due.mapWith(heldPush.heldAt) })
        .from(heldPush)
        .leftJoin(memberPresence, eq(memberPresence.userId, heldPush.userId))
        .groupBy(heldPush.userId)
        .having(lt(due, dueBefore))
        .limit(limit);
    }),
});

export function holdThreadPush(userId: string, itemId: string): HeldPushEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => upsertThreadHold({ userId, itemId, now }));
}

export function holdTurnPush(
  userId: string,
  agentId: string,
  turnId: string,
): HeldPushEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    upsertTurnHold({ userId, agentId, turnId, now }),
  );
}

export function holdReminderPush(userId: string, laterItemId: string): HeldPushEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    upsertReminderHold({ userId, laterItemId, now }),
  );
}

export function takeAbsentHolds(
  activeSince: Date,
  limit: number,
): HeldPushEffect<readonly TakenHold[]> {
  return deleteAbsentHolds({ userId: null, activeSince, limit });
}

export function takeAbsentHoldsOf(
  userId: string,
  activeSince: Date,
  limit: number,
): HeldPushEffect<readonly TakenHold[]> {
  return deleteAbsentHolds({ userId, activeSince, limit });
}

export function readOverdueHolders(
  dueBefore: Date,
  windowMs: number,
  limit: number,
): HeldPushEffect<readonly OverdueHolder[]> {
  return findOverdueHolders({ dueBefore, windowMs, limit });
}
