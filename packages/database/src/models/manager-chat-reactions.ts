import { AGENT_KIND } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { and, asc, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { managerChatMessage } from "../schemas/manager-chat-message.js";
import { managerChatReaction } from "../schemas/manager-chat-reaction.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { agentReachableBy } from "./workspace-store.js";

export const MANAGER_CHAT_REACTION_OUTCOME = {
  DONE: "done",
  NO_MESSAGE: "no-message",
} as const;

export interface ManagerChatReactionWrite {
  readonly agentId: string;
  readonly messageId: string;
  readonly by: ManagerChatAuthor;
  readonly kind: string;
  readonly emoji: string;
  readonly reacted: boolean;
  readonly now: Date;
}

export type ManagerChatReactionOutcome =
  | { readonly status: typeof MANAGER_CHAT_REACTION_OUTCOME.DONE; readonly changed: boolean }
  | { readonly status: typeof MANAGER_CHAT_REACTION_OUTCOME.NO_MESSAGE };

const ManagerChatReactionGivenSchema = Schema.Struct({
  messageId: Schema.String,
  kind: Schema.String,
  reactorKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
  reactorUserId: Schema.NullOr(Schema.String),
  reactorName: Schema.NullOr(Schema.String),
});

export type ManagerChatReactionGiven = typeof ManagerChatReactionGivenSchema.Type;

const MessageKeySchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  messageId: Schema.String,
});

const ReactionKeySchema = Schema.Struct({
  agentId: Schema.String,
  messageId: Schema.String,
  kind: Schema.String,
  reactorUserId: Schema.NullOr(Schema.String),
});

function reachedManager(userId: string, agentId: string, ...rest: (SQL | undefined)[]) {
  return and(
    eq(agentTable.id, agentId),
    eq(agentTable.kind, AGENT_KIND.MANAGER),
    agentReachableBy(userId),
    ...rest,
  );
}

const holdMessage = SqlSchema.findAll({
  Request: MessageKeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, agentId, messageId }) =>
    Database.use((db) =>
      db
        .select({ id: managerChatMessage.id })
        .from(managerChatMessage)
        .innerJoin(agentTable, eq(agentTable.id, managerChatMessage.agentId))
        .where(
          reachedManager(
            userId,
            agentId,
            eq(managerChatMessage.agentId, agentId),
            eq(managerChatMessage.id, messageId),
          ),
        )
        .limit(1)
        .for("key share", { of: managerChatMessage }),
    ),
});

const insertReaction = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ReactionKeySchema.fields,
    emoji: Schema.String,
    reactorKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ messageId: Schema.String }),
  execute: ({ now, ...row }) =>
    Database.use((db) =>
      db
        .insert(managerChatReaction)
        .values({ ...row, createdAt: now })
        .onConflictDoNothing()
        .returning({ messageId: managerChatReaction.messageId }),
    ),
});

const deleteReaction = SqlSchema.findAll({
  Request: ReactionKeySchema,
  Result: Schema.Struct({ messageId: Schema.String }),
  execute: ({ agentId, messageId, kind, reactorUserId }) =>
    Database.use((db) =>
      db
        .delete(managerChatReaction)
        .where(
          and(
            eq(managerChatReaction.agentId, agentId),
            eq(managerChatReaction.messageId, messageId),
            eq(managerChatReaction.kind, kind),
            reactorUserId === null
              ? isNull(managerChatReaction.reactorUserId)
              : eq(managerChatReaction.reactorUserId, reactorUserId),
          ),
        )
        .returning({ messageId: managerChatReaction.messageId }),
    ),
});

const findReactions = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    messageIds: Schema.Array(Schema.String),
  }),
  Result: ManagerChatReactionGivenSchema,
  execute: ({ userId, agentId, messageIds }) =>
    Database.use((db) =>
      db
        .select({
          messageId: managerChatReaction.messageId,
          kind: managerChatReaction.kind,
          reactorKind: managerChatReaction.reactorKind,
          reactorUserId: managerChatReaction.reactorUserId,
          reactorName: user.name,
        })
        .from(managerChatReaction)
        .innerJoin(agentTable, eq(agentTable.id, managerChatReaction.agentId))
        .leftJoin(user, eq(user.id, managerChatReaction.reactorUserId))
        .where(
          reachedManager(
            userId,
            agentId,
            eq(managerChatReaction.agentId, agentId),
            inArray(managerChatReaction.messageId, [...messageIds]),
          ),
        )
        .orderBy(asc(managerChatReaction.createdAt)),
    ),
});

export function reactManagerChat(
  userId: string,
  write: ManagerChatReactionWrite,
): AgentStoreEffect<ManagerChatReactionOutcome> {
  const { agentId, messageId, by, kind, emoji, reacted, now } = write;

  const key = {
    agentId,
    messageId,
    kind,
    reactorUserId: by === MANAGER_CHAT_AUTHOR.PERSON ? userId : null,
  };

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const [held] = yield* holdMessage({ userId, agentId, messageId });

        if (held === undefined)
          return { status: MANAGER_CHAT_REACTION_OUTCOME.NO_MESSAGE } as const;

        const written = reacted
          ? yield* insertReaction({ ...key, emoji, reactorKind: by, now })
          : yield* deleteReaction(key);

        return { status: MANAGER_CHAT_REACTION_OUTCOME.DONE, changed: written.length > 0 } as const;
      }),
    ),
  );
}

export function readManagerChatReactions(
  userId: string,
  agentId: string,
  messageIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, readonly ManagerChatReactionGiven[]>> {
  if (messageIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(findReactions({ userId, agentId, messageIds }), (rows) => {
    const byMessage = new Map<string, ManagerChatReactionGiven[]>();

    for (const row of rows) {
      const given = byMessage.get(row.messageId) ?? [];
      given.push(row);
      byMessage.set(row.messageId, given);
    }

    return byMessage;
  });
}
