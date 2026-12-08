import { AGENT_KIND } from "@repo/features/agent-wire";
import { and, eq, isNotNull, type SQL, sql } from "drizzle-orm";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { itemVisibleTo } from "./inbox-reach.js";
import { agentReachableBy } from "./workspace-store.js";

export const HeldMessageSchema = Schema.Struct({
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
  Request: Schema.Struct({ userId: Schema.String, messageId: Schema.String }),
  Result: HeldMessageSchema,
  execute: ({ userId, messageId }) =>
    heldMessageQuery(
      userId,
      messageIdsOf([messageId]).length === 0 ? sql`false` : eq(inboxMessage.id, messageId),
    ),
});
