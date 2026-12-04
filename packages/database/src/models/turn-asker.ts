import { AGENT_KIND } from "@repo/features/agent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { and, asc, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { member } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { conversations, messages, standingLine, turns } from "../schemas/storage.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";
import type { ConversationTarget } from "./writer.js";

const parent = alias(conversations, "parent");

const opener = alias(messages, "opener");

const sendingAgent = alias(agentTable, "sending_agent");

const lastMember = alias(member, "last_member");

const findAsker = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    turnId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({
    starter: Schema.String,
    asker: Schema.NullOr(Schema.String),
    lastMember: Schema.NullOr(Schema.String),
    byManager: Schema.Boolean,
  }),
  execute: ({ userId, conversationId, turnId }) =>
    Database.use((db) => {
      const newestTurn = db
        .select({ id: turns.id })
        .from(turns)
        .where(and(eq(turns.conversationId, agentTable.conversationId), isNotNull(turns.startedAt)))
        .orderBy(desc(turns.startedAt), desc(turns.queuedAt))
        .limit(1);

      const openingLine = db
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, agentTable.conversationId),
            eq(messages.turnId, sql`coalesce(${turnId}::uuid, (${newestTurn}))`),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        )
        .orderBy(asc(messages.seq))
        .limit(1);

      const lastMemberLine = db
        .select({ userId: lastMember.userId })
        .from(messages)
        .innerJoin(
          lastMember,
          and(
            eq(lastMember.userId, messages.senderUserId),
            eq(lastMember.organizationId, agentTable.organizationId),
          ),
        )
        .where(
          and(
            eq(messages.conversationId, agentTable.conversationId),
            eq(messages.role, MESSAGE_ROLE.USER),
            eq(messages.sender, MESSAGE_SENDER.MEMBER),
            standingLine(messages),
          ),
        )
        .orderBy(desc(messages.seq))
        .limit(1);

      return db
        .select({
          starter: agentTable.userId,
          asker: member.userId,
          lastMember: sql<string | null>`(${lastMemberLine})`,
          byManager: sql<boolean>`coalesce(${sendingAgent.kind} = ${AGENT_KIND.MANAGER}, false)`,
        })
        .from(conversations)
        .leftJoin(parent, eq(parent.id, conversations.parentConversationId))
        .innerJoin(
          agentTable,
          eq(agentTable.conversationId, sql`coalesce(${parent.id}, ${conversations.id})`),
        )
        .leftJoin(opener, eq(opener.id, sql`(${openingLine})`))
        .leftJoin(
          automation,
          and(
            eq(opener.sender, MESSAGE_SENDER.AUTOMATION),
            eq(automation.id, opener.senderAutomationId),
          ),
        )
        .leftJoin(
          sendingAgent,
          and(
            eq(opener.sender, MESSAGE_SENDER.AGENT),
            eq(sendingAgent.id, opener.senderAgentId),
            ne(sendingAgent.id, agentTable.id),
          ),
        )
        .leftJoin(
          member,
          and(
            eq(
              member.userId,
              sql`case ${opener.sender}
                  when ${MESSAGE_SENDER.MEMBER} then ${opener.senderUserId}
                  when ${MESSAGE_SENDER.AUTOMATION} then ${automation.userId}
                  when ${MESSAGE_SENDER.AGENT} then coalesce(${opener.senderUserId}, ${sendingAgent.userId})
                end`,
            ),
            eq(member.organizationId, agentTable.organizationId),
          ),
        )
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .limit(1);
    }),
});

export function turnAsker(
  target: ConversationTarget,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.map(
    findAsker({ ...target, turnId: null }),
    Option.match({
      onNone: () => target.userId,
      onSome: ({ starter, asker }) => asker ?? starter,
    }),
  );
}

export function startAsker(
  target: ConversationTarget,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.map(
    findAsker({ ...target, turnId: null }),
    Option.match({
      onNone: () => target.userId,
      onSome: ({ starter, asker, lastMember }) => asker ?? lastMember ?? starter,
    }),
  );
}

export function askAddressee(
  target: ConversationTarget,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.map(
    findAsker({ ...target, turnId: null }),
    Option.match({
      onNone: () => target.userId,
      onSome: ({ starter, asker, byManager }) => (byManager ? starter : (asker ?? starter)),
    }),
  );
}

/** Who asked for one turn of the conversation, by its id, rather than its newest: a turn read after it settled, when another may have started since. */
export function askerOfTurn(
  target: ConversationTarget,
  turnId: string,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.map(
    findAsker({ ...target, turnId }),
    Option.match({
      onNone: () => target.userId,
      onSome: ({ starter, asker }) => asker ?? starter,
    }),
  );
}
