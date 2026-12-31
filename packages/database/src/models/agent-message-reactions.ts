import { managerFaceSchema } from "@repo/features/manager-face";
import { MESSAGE_CHANNEL, MESSAGE_ROLE } from "@repo/wire";
import { and, asc, desc, eq, exists, inArray, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentMessageReaction } from "../schemas/agent-message-reaction.js";
import { message, thread } from "../schemas/message.js";
import { AGENT_LINE_ID, betweenAgents, reaction } from "../schemas/reaction.js";
import { messages, standingLine } from "../schemas/storage.js";
import { agentVisibleTo } from "./workspace-store.js";

type ReactionEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface AgentLineHeard {
  readonly userId: string;
  readonly conversationId: string;
  readonly senderAgentId: string;
}

export interface AgentMessageReactionWrite {
  readonly senderAgentId: string;
  readonly lineId: string;
  readonly reactorAgentId: string;
  readonly kind: string;
  readonly emoji: string;
  readonly reacted: boolean;
  readonly now: Date;
}

const AgentMessageReactionGivenSchema = Schema.Struct({
  lineId: Schema.String,
  kind: Schema.String,
  emoji: Schema.String,
  reactorAgentId: Schema.String,
  reactorTitle: Schema.NullOr(Schema.String),
  reactorModel: Schema.String,
  reactorFace: Schema.NullOr(managerFaceSchema),
});

export type AgentMessageReactionGiven = typeof AgentMessageReactionGivenSchema.Type;

const reactor = alias(agentTable, "reactor");

function agentSeenBy(readerId: string, agentId: SQLWrapper | string) {
  return exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.id, agentId), agentVisibleTo(readerId))),
  );
}

const findNewestLineFrom = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    senderAgentId: Schema.String,
  }),
  Result: Schema.Struct({ clientId: Schema.String }),
  execute: ({ userId, conversationId, senderAgentId }) =>
    Database.use((db) =>
      db
        .select({ clientId: messages.clientId })
        .from(messages)
        .where(
          and(
            eq(messages.userId, userId),
            eq(messages.conversationId, conversationId),
            eq(messages.role, MESSAGE_ROLE.USER),
            eq(messages.senderAgentId, senderAgentId),
            sql`${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.AGENT_MESSAGE}`,
            standingLine(messages),
          ),
        )
        .orderBy(desc(messages.seq))
        .limit(1),
    ),
});

const insertReaction = SqlSchema.void({
  Request: Schema.Struct({
    senderAgentId: Schema.String,
    lineId: Schema.String,
    reactorAgentId: Schema.String,
    kind: Schema.String,
    emoji: Schema.String,
    createdAt: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) => db.insert(agentMessageReaction).values(row).onConflictDoNothing()),
});

const deleteReaction = SqlSchema.void({
  Request: Schema.Struct({
    senderAgentId: Schema.String,
    lineId: Schema.String,
    reactorAgentId: Schema.String,
    kind: Schema.String,
  }),
  execute: ({ senderAgentId, lineId, reactorAgentId, kind }) =>
    Database.use((db) =>
      db
        .delete(agentMessageReaction)
        .where(
          and(
            eq(agentMessageReaction.senderAgentId, senderAgentId),
            eq(agentMessageReaction.lineId, lineId),
            eq(agentMessageReaction.reactorAgentId, reactorAgentId),
            eq(agentMessageReaction.kind, kind),
          ),
        ),
    ),
});

const findGiven = SqlSchema.findAll({
  Request: Schema.Struct({
    readerId: Schema.String,
    agentId: Schema.String,
    lineIds: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  Result: AgentMessageReactionGivenSchema,
  execute: ({ readerId, agentId, lineIds }) =>
    Database.use((db) =>
      db
        .select({
          lineId: AGENT_LINE_ID,
          kind: reaction.kind,
          emoji: reaction.emoji,
          reactorAgentId: reactor.id,
          reactorTitle: reactor.title,
          reactorModel: reactor.model,
          reactorFace: reactor.face,
        })
        .from(reaction)
        .innerJoin(message, eq(message.id, reaction.messageId))
        .innerJoin(thread, eq(thread.id, message.threadId))
        .innerJoin(reactor, eq(reactor.id, reaction.reactorAgentId))
        .where(
          and(
            betweenAgents(sql`${agentId}::uuid`),
            lineIds === undefined ? undefined : inArray(message.clientKey, [...lineIds]),
            agentSeenBy(readerId, agentId),
            agentSeenBy(readerId, reactor.id),
          ),
        )
        .orderBy(asc(reaction.createdAt), asc(reaction.reactorAgentId)),
    ),
});

export function newestAgentLineFrom(heard: AgentLineHeard): ReactionEffect<Option.Option<string>> {
  return Effect.map(
    findNewestLineFrom(heard),
    Option.map((line) => line.clientId),
  );
}

export function reactAgentMessage(write: AgentMessageReactionWrite): ReactionEffect<void> {
  const { reacted, now, emoji, ...key } = write;

  return reacted ? insertReaction({ ...key, emoji, createdAt: now }) : deleteReaction(key);
}

export function readAgentMessageReactions(
  readerId: string,
  agentId: string,
  lineIds?: readonly string[],
): ReactionEffect<readonly AgentMessageReactionGiven[]> {
  if (lineIds?.length === 0) return Effect.succeed([]);

  return findGiven({ readerId, agentId, ...(lineIds === undefined ? undefined : { lineIds }) });
}
