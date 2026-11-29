import { MESSAGE_ROLE } from "@repo/wire";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { member } from "../schemas/auth.js";
import { automation } from "../schemas/automation.js";
import { conversations, messages, turns } from "../schemas/storage.js";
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
 * Note that an agent's line answers the member that agent was acting for as
 * it sent the line, where its row keeps one (`messages.sender_asker_user_id`),
 * ahead of that agent's starter, because a Manager's orchestrator relaying a
 * member's ask relays the member, not its own account. That is how a member's
 * ask carries down a chain of agents: each line an agent sends another keeps
 * the member its sender acted for (`actingMember`), read as it was sent.
 *
 * `actingMember` is who an agent acts for in a pull request it opens: the
 * member behind the line that opened its turn under way, a member's own or
 * one an agent relayed, else the member behind the line it was started on;
 * none where no member stands behind either, such as an automation's run.
 */

/** The conversation a worker was delegated from, through which its own agent is read. */
const parent = alias(conversations, "parent");

/** The line that opened the agent's turn under way. */
const opener = alias(messages, "opener");

/** The line the agent was started on, the first of the developer's lines its conversation took. */
const startLine = alias(messages, "start_line");

/** The agent that sent the opening line, where another agent did. */
const sendingAgent = alias(agentTable, "sending_agent");

/** The member behind the opening line, and behind the line the agent was started on, as `actingMember` reads them. */
const openerMember = alias(member, "opener_member");
const startMember = alias(member, "start_member");

/** The member behind a line as `actingMember` reads it: the member who sent it, or the member the agent that sent it acted for. */
function actingSenderOf(line: {
  readonly sender: AnyPgColumn;
  readonly senderUserId: AnyPgColumn;
  readonly senderAskerUserId: AnyPgColumn;
}) {
  return sql`case ${line.sender}
    when ${MESSAGE_SENDER.MEMBER} then ${line.senderUserId}
    when ${MESSAGE_SENDER.AGENT} then ${line.senderAskerUserId}
  end`;
}

const findAsker = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    conversationId: Schema.String,
    turnId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({
    starter: Schema.String,
    asker: Schema.NullOr(Schema.String),
    turnMember: Schema.NullOr(Schema.String),
    startMember: Schema.NullOr(Schema.String),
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
            eq(messages.turnId, turnId ?? sql`(${newestTurn})`),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        )
        .orderBy(asc(messages.seq))
        .limit(1);

      const firstLine = db
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.conversationId, agentTable.conversationId),
            eq(messages.role, MESSAGE_ROLE.USER),
          ),
        )
        .orderBy(asc(messages.seq))
        .limit(1);

      return (
        db
          .select({
            starter: agentTable.userId,
            asker: member.userId,
            turnMember: openerMember.userId,
            startMember: startMember.userId,
          })
          .from(conversations)
          .leftJoin(parent, eq(parent.id, conversations.parentConversationId))
          .innerJoin(
            agentTable,
            eq(agentTable.conversationId, sql`coalesce(${parent.id}, ${conversations.id})`),
          )
          .leftJoin(opener, eq(opener.id, sql`(${openingLine})`))
          .leftJoin(startLine, eq(startLine.id, sql`(${firstLine})`))
          .leftJoin(
            automation,
            and(
              eq(opener.sender, MESSAGE_SENDER.AUTOMATION),
              eq(automation.id, opener.senderAutomationId),
            ),
          )
          .leftJoin(
            sendingAgent,
            and(eq(opener.sender, MESSAGE_SENDER.AGENT), eq(sendingAgent.id, opener.senderAgentId)),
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
                  when ${MESSAGE_SENDER.AGENT} then coalesce(${opener.senderAskerUserId}, ${sendingAgent.userId})
                end`,
              ),
              eq(member.organizationId, agentTable.organizationId),
            ),
          )
          .leftJoin(
            openerMember,
            and(
              eq(openerMember.userId, actingSenderOf(opener)),
              eq(openerMember.organizationId, agentTable.organizationId),
            ),
          )
          .leftJoin(
            startMember,
            and(
              eq(startMember.userId, actingSenderOf(startLine)),
              eq(startMember.organizationId, agentTable.organizationId),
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
 * or the member the agent that sent it acted for, else that agent's
 * starter, else the agent's starter; the
 * conversation's own account where it is no agent's.
 */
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

/**
 * Who the agent of the conversation given acts for, as the module says: the
 * member behind the line that opened its turn under way, or the turn given
 * where one is, such as a settled turn its report tells of, else the member
 * behind the line it was started on, each while still a member of its
 * workspace; none where no member stands behind either, and none for a
 * conversation of another account or of no agent.
 */
export function actingMember(
  target: ConversationTarget,
  turnId?: string,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findAsker({ ...target, turnId: turnId ?? null }),
    Option.flatMap(({ turnMember, startMember }) =>
      Option.fromNullishOr(turnMember ?? startMember),
    ),
  );
}
