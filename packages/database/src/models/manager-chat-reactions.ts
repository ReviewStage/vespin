import { AGENT_KIND } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { and, asc, eq, inArray, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { managerChatReaction } from "../schemas/manager-chat-reaction.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { agentReachableBy, itemVisibleTo } from "./workspace-store.js";

export const MANAGER_CHAT_REACTION_OUTCOME = {
  DONE: "done",
  NO_MESSAGE: "no-message",
} as const;

const HeldMessageSchema = Schema.Struct({
  id: Schema.String,
  agentId: Schema.String,
  chatId: Schema.NullOr(Schema.String),
});

export type HeldMessage = typeof HeldMessageSchema.Type;

export const MESSAGE_AGENT = sql<string>`coalesce(${inboxMessage.agentId}, ${inboxItem.agentId})`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function messageReachableBy(userId: string): SQL {
  return sql`((${isNotNull(inboxMessage.chatId)} and ${eq(agentTable.kind, AGENT_KIND.MANAGER)} and ${agentReachableBy(userId)}) or (${isNotNull(inboxItem.id)} and ${itemVisibleTo(userId)}))`;
}

export function reachedManager(userId: string, agentId: string, ...rest: (SQL | undefined)[]) {
  return and(
    eq(agentTable.id, agentId),
    eq(agentTable.kind, AGENT_KIND.MANAGER),
    agentReachableBy(userId),
    ...rest,
  );
}

function heldMessageQuery(userId: string, where: SQL | undefined) {
  return Database.use((db) =>
    db
      .select({
        id: sql<string>`${inboxMessage.id}::text`,
        agentId: sql<string>`${MESSAGE_AGENT}::text`,
        chatId: inboxMessage.chatId,
      })
      .from(inboxMessage)
      .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
      .innerJoin(agentTable, eq(agentTable.id, MESSAGE_AGENT))
      .where(and(where, messageReachableBy(userId)))
      .limit(1)
      .for("key share", { of: inboxMessage }),
  );
}

export function messageIdsOf(ids: readonly string[]): readonly string[] {
  return ids.filter((id) => UUID.test(id));
}

export const holdChatMessage = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    messageId: Schema.String,
  }),
  Result: HeldMessageSchema,
  execute: ({ userId, agentId, messageId }) =>
    heldMessageQuery(
      userId,
      and(
        reachedManager(userId, agentId),
        eq(inboxMessage.agentId, agentId),
        eq(inboxMessage.chatId, messageId),
      ),
    ),
});

export const holdMessage = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    messageId: Schema.String,
  }),
  Result: HeldMessageSchema,
  execute: ({ userId, agentId, messageId }) =>
    heldMessageQuery(
      userId,
      messageIdsOf([messageId]).length === 0
        ? sql`false`
        : and(eq(inboxMessage.id, messageId), eq(agentTable.id, agentId)),
    ),
});

export interface ManagerChatReactionWrite {
  readonly agentId: string;
  readonly messageId: string;
  readonly by: ManagerChatAuthor;
  readonly kind: string;
  readonly emoji: string;
  readonly reacted: boolean;
  readonly now: Date;
}

export interface MessageReactionWrite {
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

const ReactionKeySchema = Schema.Struct({
  ...HeldMessageSchema.fields,
  kind: Schema.String,
  reactorUserId: Schema.NullOr(Schema.String),
});

function reactionOfMessage(): SQL {
  return sql`(${managerChatReaction.inboxMessageId} = ${inboxMessage.id} or (${managerChatReaction.agentId} = ${inboxMessage.agentId} and ${managerChatReaction.messageId} = ${inboxMessage.chatId}))`;
}

const insertReaction = SqlSchema.findAll({
  Request: Schema.Struct({
    ...ReactionKeySchema.fields,
    emoji: Schema.String,
    reactorKind: Schema.Literals(Object.values(MANAGER_CHAT_AUTHOR)),
    now: Schema.Date,
  }),
  Result: Schema.Struct({ kind: Schema.String }),
  execute: ({ id, chatId, now, ...row }) =>
    Database.use((db) =>
      db
        .insert(managerChatReaction)
        .values({ ...row, messageId: chatId, inboxMessageId: id, createdAt: now })
        .onConflictDoNothing()
        .returning({ kind: managerChatReaction.kind }),
    ),
});

const deleteReaction = SqlSchema.findAll({
  Request: ReactionKeySchema,
  Result: Schema.Struct({ kind: Schema.String }),
  execute: ({ id, agentId, chatId, kind, reactorUserId }) =>
    Database.use((db) =>
      db
        .delete(managerChatReaction)
        .where(
          and(
            or(
              eq(managerChatReaction.inboxMessageId, id),
              chatId === null
                ? undefined
                : and(
                    eq(managerChatReaction.agentId, agentId),
                    eq(managerChatReaction.messageId, chatId),
                  ),
            ),
            eq(managerChatReaction.kind, kind),
            reactorUserId === null
              ? isNull(managerChatReaction.reactorUserId)
              : eq(managerChatReaction.reactorUserId, reactorUserId),
          ),
        )
        .returning({ kind: managerChatReaction.kind }),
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
    givenQuery(
      userId,
      sql<string>`${inboxMessage.chatId}`,
      and(
        reachedManager(userId, agentId),
        eq(inboxMessage.agentId, agentId),
        inArray(inboxMessage.chatId, [...messageIds]),
      ),
    ),
});

const findMessageReactions = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, messageIds: Schema.Array(Schema.String) }),
  Result: ManagerChatReactionGivenSchema,
  execute: ({ userId, messageIds }) =>
    givenQuery(
      userId,
      sql<string>`${inboxMessage.id}::text`,
      inArray(inboxMessage.id, [...messageIds]),
    ),
});

function givenQuery(userId: string, messageId: SQL<string>, where: SQL | undefined) {
  return Database.use((db) =>
    db
      .select({
        messageId,
        kind: managerChatReaction.kind,
        reactorKind: managerChatReaction.reactorKind,
        reactorUserId: managerChatReaction.reactorUserId,
        reactorName: user.name,
      })
      .from(inboxMessage)
      .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
      .innerJoin(agentTable, eq(agentTable.id, MESSAGE_AGENT))
      .innerJoin(managerChatReaction, reactionOfMessage())
      .leftJoin(user, eq(user.id, managerChatReaction.reactorUserId))
      .where(and(where, messageReachableBy(userId)))
      .orderBy(asc(managerChatReaction.createdAt)),
  );
}

function reactionWritten(
  userId: string,
  held: HeldMessage | undefined,
  write: Omit<MessageReactionWrite, "agentId" | "messageId">,
) {
  return Effect.gen(function* () {
    if (held === undefined) return { status: MANAGER_CHAT_REACTION_OUTCOME.NO_MESSAGE } as const;
    const { by, kind, emoji, reacted, now } = write;
    const key = { ...held, kind, reactorUserId: by === MANAGER_CHAT_AUTHOR.PERSON ? userId : null };

    const written = reacted
      ? yield* insertReaction({ ...key, emoji, reactorKind: by, now })
      : yield* deleteReaction(key);

    return { status: MANAGER_CHAT_REACTION_OUTCOME.DONE, changed: written.length > 0 } as const;
  });
}

function byMessageOf(
  rows: readonly ManagerChatReactionGiven[],
): ReadonlyMap<string, readonly ManagerChatReactionGiven[]> {
  const byMessage = new Map<string, ManagerChatReactionGiven[]>();

  for (const row of rows) {
    const given = byMessage.get(row.messageId) ?? [];
    given.push(row);
    byMessage.set(row.messageId, given);
  }

  return byMessage;
}

export function reactManagerChat(
  userId: string,
  write: ManagerChatReactionWrite,
): AgentStoreEffect<ManagerChatReactionOutcome> {
  const { agentId, messageId, ...rest } = write;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.flatMap(holdChatMessage({ userId, agentId, messageId }), ([held]) =>
        reactionWritten(userId, held, rest),
      ),
    ),
  );
}

export function reactMessage(
  userId: string,
  write: MessageReactionWrite,
): AgentStoreEffect<ManagerChatReactionOutcome> {
  const { agentId, messageId, ...rest } = write;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.flatMap(holdMessage({ userId, agentId, messageId }), ([held]) =>
        reactionWritten(userId, held, rest),
      ),
    ),
  );
}

export function readManagerChatReactions(
  userId: string,
  agentId: string,
  messageIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, readonly ManagerChatReactionGiven[]>> {
  if (messageIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(findReactions({ userId, agentId, messageIds }), byMessageOf);
}

export function readMessageReactions(
  userId: string,
  messageIds: readonly string[],
): AgentStoreEffect<ReadonlyMap<string, readonly ManagerChatReactionGiven[]>> {
  const ids = messageIdsOf(messageIds);

  if (ids.length === 0) return Effect.succeed(new Map());

  return Effect.map(findMessageReactions({ userId, messageIds: ids }), byMessageOf);
}
