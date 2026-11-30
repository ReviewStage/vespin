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

/**
 * turn-asker.ts -- who asked for an agent's turn under way: the member whose line opened it, its starter standing in.
 *
 * The asker is read from the rows alone, never from what a model says: the
 * first of the developer's lines the agent's newest started turn took, read
 * through a worker's conversation to the agent it was delegated from. A
 * member's line answers that member (`messages.sender_user_id`), an
 * automation's run answers the automation's creator
 * (`messages.sender_automation_id`), and another agent's line, such as the
 * report of one the agent started, answers that agent's starter
 * (`messages.sender_agent_id`), each while they are still a member of the
 * agent's workspace. A turn GitHub, a wakeup, or the app opened, a line from
 * before lines named their sender, a deleted automation or agent, and an
 * account that since left the workspace have no asker, so the agent's
 * starter, its owner, stands in. Every place that acts for whoever asked
 * reads this one read, so "who asked" means one thing everywhere.
 *
 * A Manager's start in a turn no one asked for is made for the member who
 * last wrote to that Manager (`startAsker`), rather than its owner, so an
 * agent it starts on a wakeup or a GitHub event belongs to the member whose
 * work it carries on; its owner stands in only where no member ever wrote.
 * Note that a wakeup's line is the agent's own, which asks nothing.
 *
 * A Manager's ask that names no one waits on the turn's asker too
 * (`askAddressee`), but never on the starter of another Manager whose line
 * opened the turn: that Manager is shared and was most likely answering
 * this one, so the agent's own starter stands in. Note that only the ask's
 * addressee reads it so, since what a turn may reach or act with (its
 * integrations, its machines) still answers the member behind that line.
 */

/** The conversation a worker was delegated from, through which its own agent is read. */
const parent = alias(conversations, "parent");

/** The line that opened the agent's turn under way. */
const opener = alias(messages, "opener");

/** The agent that sent the opening line, where another agent did. */
const sendingAgent = alias(agentTable, "sending_agent");

/** The membership of the member who last wrote to the agent, read for `startAsker`. */
const lastMember = alias(member, "last_member");

const findAsker = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, conversationId: Schema.String }),
  Result: Schema.Struct({
    starter: Schema.String,
    asker: Schema.NullOr(Schema.String),
    lastMember: Schema.NullOr(Schema.String),
    byManager: Schema.Boolean,
  }),
  execute: ({ userId, conversationId }) =>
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
            eq(messages.turnId, sql`(${newestTurn})`),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        )
        .orderBy(asc(messages.seq))
        .limit(1);

      // The member who wrote to the agent last, while still a member of its workspace.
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
            // A line its hand-over withdrew was never sent, so it asks nothing.
            standingLine(messages),
          ),
        )
        .orderBy(desc(messages.seq))
        .limit(1);

      return (
        db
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
              // A wakeup's line is the agent's own, which asks nothing.
              ne(sendingAgent.id, agentTable.id),
            ),
          )
          // Note that a former member asks nothing, so their line hands the turn to the starter rather than to an account outside the workspace.
          .leftJoin(
            member,
            and(
              eq(
                member.userId,
                sql`case ${opener.sender}
                  when ${MESSAGE_SENDER.MEMBER} then ${opener.senderUserId}
                  when ${MESSAGE_SENDER.AUTOMATION} then ${automation.userId}
                  when ${MESSAGE_SENDER.AGENT} then ${sendingAgent.userId}
                end`,
              ),
              eq(member.organizationId, agentTable.organizationId),
            ),
          )
          .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
          .limit(1)
      );
    }),
});

/**
 * Who asked for the turn under way in the conversation given, as the module
 * says: the member whose line opened it, or the creator of the automation
 * or the starter of the agent that sent it, else the agent's starter; the
 * conversation's own account where it is no agent's.
 */
export function turnAsker(
  target: ConversationTarget,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.map(
    findAsker(target),
    Option.match({
      onNone: () => target.userId,
      onSome: ({ starter, asker }) => asker ?? starter,
    }),
  );
}

/**
 * Who a Manager's start in the turn under way is for, as the module says:
 * the turn's asker, else the member who last wrote to the agent, else its
 * starter; the conversation's own account where it is no agent's.
 */
export function startAsker(
  target: ConversationTarget,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.map(
    findAsker(target),
    Option.match({
      onNone: () => target.userId,
      onSome: ({ starter, asker, lastMember }) => asker ?? lastMember ?? starter,
    }),
  );
}

/**
 * Whom a Manager's ask that names no one waits on, as the module says: the
 * turn's asker, but its starter where another Manager's line opened the
 * turn; the conversation's own account where it is no agent's.
 */
export function askAddressee(
  target: ConversationTarget,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.map(
    findAsker(target),
    Option.match({
      onNone: () => target.userId,
      onSome: ({ starter, asker, byManager }) => (byManager ? starter : (asker ?? starter)),
    }),
  );
}
