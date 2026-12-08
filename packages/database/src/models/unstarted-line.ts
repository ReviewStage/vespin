import { TURN_OPEN } from "@repo/wire";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import type { ConversationTarget } from "./writer.js";

const TargetSchema = Schema.Struct({ userId: Schema.String, conversationId: Schema.String });

const lockConversation = SqlSchema.findOneOption({
  Request: TargetSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .for("update"),
    ),
});

const findRanOrOpenTurn = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (conversationId) =>
    Database.use((db) =>
      db
        .select({ id: turns.id })
        .from(turns)
        .where(
          and(
            eq(turns.conversationId, conversationId),
            or(isNotNull(turns.startedAt), inArray(turns.status, [...TURN_OPEN])),
          ),
        )
        .limit(1),
    ),
});

const findLine = SqlSchema.findOneOption({
  Request: Schema.Struct({ conversationId: Schema.String, clientId: Schema.String }),
  Result: Schema.Struct({
    id: Schema.String,
    withdrawn: Schema.Boolean,
    turnEnded: Schema.Boolean,
  }),
  execute: ({ conversationId, clientId }) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          withdrawn: sql<boolean>`${messages.withdrawnAt} is not null`,
          turnEnded: sql<boolean>`exists (select 1 from ${turns} where ${turns.id} = coalesce(${messages.turnId}, ${messages.awaitsTurnId}))`,
        })
        .from(messages)
        .where(and(eq(messages.conversationId, conversationId), eq(messages.clientId, clientId))),
    ),
});

const withdrawLine = SqlSchema.void({
  Request: Schema.Struct({ id: Schema.String, at: Schema.Date }),
  execute: ({ id, at }) =>
    Database.use((db) =>
      db
        .update(messages)
        .set({ turnId: null, awaitsTurnId: null, withdrawnAt: at })
        .where(eq(messages.id, id)),
    ),
});

export function unstartedLineFreed(
  target: ConversationTarget,
  clientId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return inTransaction(
    Effect.gen(function* () {
      if (Option.isNone(yield* lockConversation(target))) return false;

      if ((yield* findRanOrOpenTurn(target.conversationId)).length > 0) return false;
      const line = yield* findLine({ conversationId: target.conversationId, clientId });

      if (Option.isNone(line)) return true;

      if (!line.value.withdrawn && !line.value.turnEnded) return false;
      const at = new Date(yield* Clock.currentTimeMillis);
      yield* withdrawLine({ id: line.value.id, at });

      return true;
    }),
  );
}
