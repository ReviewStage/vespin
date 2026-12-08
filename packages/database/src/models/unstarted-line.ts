import { TURN_OPEN } from "@repo/wire";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { Clock, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { runnerLine } from "../schemas/runner-line.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";

const AgentLineSchema = Schema.Struct({
  userId: Schema.String,
  conversationId: Schema.String,
  agentId: Schema.String,
  clientId: Schema.String,
});

type AgentLine = typeof AgentLineSchema.Type;

const lockConversation = SqlSchema.findOneOption({
  Request: AgentLineSchema,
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
  Request: AgentLineSchema,
  Result: Schema.Struct({
    id: Schema.String,
    withdrawn: Schema.Boolean,
    turnEnded: Schema.Boolean,
  }),
  execute: ({ conversationId, agentId, clientId }) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          withdrawn: sql<boolean>`${messages.withdrawnAt} is not null`,
          turnEnded: sql<boolean>`exists (select 1 from ${turns} where ${turns.id} = coalesce(${messages.turnId}, ${messages.awaitsTurnId}))`,
        })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.clientId, clientId),
            eq(messages.sender, MESSAGE_SENDER.AGENT),
            eq(messages.senderAgentId, agentId),
          ),
        ),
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

const rewindTranscript = SqlSchema.void({
  Request: Schema.String,
  execute: (conversationId) =>
    Database.use((db) =>
      db
        .update(conversations)
        .set({
          journalRevision: sql`${conversations.journalRevision} + 1`,
          rewoundRevision: sql`${conversations.journalRevision} + 1`,
        })
        .where(eq(conversations.id, conversationId)),
    ),
});

const dropUnacceptedRunnerLine = SqlSchema.void({
  Request: AgentLineSchema,
  execute: ({ userId, agentId, clientId }) =>
    Database.use((db) =>
      db
        .delete(runnerLine)
        .where(
          and(
            eq(runnerLine.userId, userId),
            eq(runnerLine.agentId, agentId),
            sql`${runnerLine.lineId}::text = ${clientId}`,
            isNull(runnerLine.acceptedAt),
          ),
        ),
    ),
});

export function unstartedLineFreed(
  line: AgentLine,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return inTransaction(
    Effect.gen(function* () {
      if (Option.isNone(yield* lockConversation(line))) return false;

      if ((yield* findRanOrOpenTurn(line.conversationId)).length > 0) return false;
      const found = yield* findLine(line);

      if (Option.isNone(found)) return true;

      if (!found.value.withdrawn && !found.value.turnEnded) return false;
      const at = new Date(yield* Clock.currentTimeMillis);
      yield* withdrawLine({ id: found.value.id, at });
      yield* dropUnacceptedRunnerLine(line);

      if (!found.value.withdrawn) yield* rewindTranscript(line.conversationId);

      return true;
    }),
  );
}
