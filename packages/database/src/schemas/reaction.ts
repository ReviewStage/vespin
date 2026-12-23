import { sql } from "drizzle-orm";
import { check, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";
import { createdAt, literal } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { message } from "./message.js";

export type ReactionActor = typeof MESSAGE_SENDER.MEMBER | typeof MESSAGE_SENDER.AGENT;

export const reaction = pgTable(
  "reaction",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    actorKind: text("actor_kind").$type<ReactionActor>().notNull(),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "cascade" }),
    actorAgentId: uuid("actor_agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    emoji: text("emoji").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("reaction_message").on(table.messageId),
    uniqueIndex("reaction_message_user")
      .on(table.messageId, table.kind, table.actorUserId)
      .where(sql`${table.actorUserId} is not null`),
    uniqueIndex("reaction_message_agent")
      .on(table.messageId, table.kind, table.actorAgentId)
      .where(sql`${table.actorAgentId} is not null`),
    index("reaction_actor_user").on(table.actorUserId).where(sql`${table.actorUserId} is not null`),
    index("reaction_actor_agent")
      .on(table.actorAgentId)
      .where(sql`${table.actorAgentId} is not null`),
    check(
      "reaction_actor",
      sql`(${table.actorKind} = ${literal(MESSAGE_SENDER.MEMBER)} and ${table.actorUserId} is not null and ${table.actorAgentId} is null) or (${table.actorKind} = ${literal(MESSAGE_SENDER.AGENT)} and ${table.actorAgentId} is not null and ${table.actorUserId} is null)`,
    ),
    check("reaction_kind", sql`${table.kind} <> '' and ${table.emoji} <> ''`),
  ],
);
