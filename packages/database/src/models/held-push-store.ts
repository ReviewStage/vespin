import { eq, inArray, lt, min } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { heldPush } from "../schemas/held-push.js";
import { readLastActive, readPresences } from "./presence-store.js";

type HeldPushEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const TakenHoldSchema = Schema.Struct({
  userId: Schema.String,
  inboxItemId: Schema.NullOr(Schema.String),
  agentId: Schema.NullOr(Schema.String),
  turnId: Schema.NullOr(Schema.String),
  laterItemId: Schema.NullOr(Schema.String),
  heldAt: Schema.Date,
});

export type TakenHold = typeof TakenHoldSchema.Type;

export interface OverdueHolder {
  readonly userId: string;
  readonly dueAt: Date;
}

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

const deleteHolds = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    limit: Schema.Number,
  }),
  Result: TakenHoldSchema,
  execute: ({ userId, limit }) =>
    Database.use((db) =>
      db
        .delete(heldPush)
        .where(
          inArray(
            heldPush.id,
            queryBuilder
              .select({ id: heldPush.id })
              .from(heldPush)
              .where(eq(heldPush.userId, userId))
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
        }),
    ),
});

const findHoldersBefore = SqlSchema.findAll({
  Request: Schema.Date,
  Result: Schema.Struct({ userId: Schema.String, heldAt: Schema.Date }),
  execute: (heldBefore) =>
    Database.use((db) => {
      const heldAt = min(heldPush.heldAt);

      return db
        .select({ userId: heldPush.userId, heldAt: heldAt.mapWith(heldPush.heldAt) })
        .from(heldPush)
        .groupBy(heldPush.userId)
        .having(lt(heldAt, heldBefore));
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

export function takeAbsentHoldsOf(
  userId: string,
  activeSince: Date,
  limit: number,
): HeldPushEffect<readonly TakenHold[]> {
  return Effect.flatMap(readLastActive(userId), (last) =>
    Option.exists(last, (at) => at > activeSince)
      ? Effect.succeed([])
      : deleteHolds({ userId, limit }),
  );
}

export function readOverdueHolders(
  dueBefore: Date,
  windowMs: number,
  limit: number,
): HeldPushEffect<readonly OverdueHolder[]> {
  return Effect.gen(function* () {
    const holders = yield* findHoldersBefore(dueBefore);
    const presences = yield* readPresences(holders.map(({ userId }) => userId));

    return holders
      .map(({ userId, heldAt }) => {
        const presentUntil = Option.match(presences.get(userId)?.activeAt ?? Option.none(), {
          onNone: () => 0,
          onSome: (at) => at.getTime() + windowMs,
        });

        const dueAt = new Date(Math.max(heldAt.getTime(), presentUntil));

        return { userId, dueAt };
      })
      .filter(({ dueAt }) => dueAt < dueBefore)
      .slice(0, limit);
  });
}
