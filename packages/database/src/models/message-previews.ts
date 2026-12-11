import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { and, eq, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { task } from "../schemas/task.js";
import { InstantColumnSchema } from "./columns.js";
import { agentReachableBy, itemVisibleTo } from "./workspace-store.js";

const addressee = alias(user, "addressee");

const LinkedMessageSchema = Schema.Struct({
  author: Schema.Literals(Object.values(INBOX_MESSAGE_AUTHOR)),
  userId: Schema.NullOr(Schema.String),
  authorName: Schema.NullOr(Schema.String),
  text: Schema.String,
  createdAt: InstantColumnSchema,
  threadTitle: Schema.NullOr(Schema.String),
  itemId: Schema.NullOr(Schema.String),
  chatId: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  taskName: Schema.NullOr(Schema.String),
  addresseeId: Schema.NullOr(Schema.String),
  addresseeName: Schema.NullOr(Schema.String),
});

export type LinkedMessage = typeof LinkedMessageSchema.Type;

const LinkedMessageKeySchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  chatId: Schema.String,
  rowId: Schema.NullOr(Schema.String),
});

function ofChat(userId: string, agentId: string, chatId: string): SQL | undefined {
  return and(
    eq(inboxMessage.agentId, agentId),
    eq(inboxMessage.chatId, chatId),
    eq(agentTable.kind, AGENT_KIND.MANAGER),
    agentReachableBy(userId),
  );
}

function ofItemRow(userId: string, agentId: string, rowId: string): SQL | undefined {
  return and(eq(inboxMessage.id, rowId), eq(inboxItem.agentId, agentId), itemVisibleTo(userId));
}

const findLinkedMessage = SqlSchema.findAll({
  Request: LinkedMessageKeySchema,
  Result: LinkedMessageSchema,
  execute: ({ userId, agentId, chatId, rowId }) =>
    Database.use((db) =>
      db
        .select({
          author: inboxMessage.author,
          userId: sql<
            string | null
          >`case when ${inboxMessage.slackAuthor} is null then ${inboxMessage.userId} end`,
          authorName: sql<
            string | null
          >`coalesce(${inboxMessage.slackAuthor} ->> 'name', ${inboxMessage.authorName}, ${user.name})`,
          text: inboxMessage.text,
          createdAt: inboxMessage.createdAt,
          threadTitle: inboxItem.title,
          itemId: inboxMessage.itemId,
          chatId: inboxMessage.chatId,
          taskId: inboxItem.taskId,
          taskName: task.name,
          addresseeId: inboxItem.addresseeId,
          addresseeName: addressee.name,
        })
        .from(inboxMessage)
        .leftJoin(agentTable, eq(agentTable.id, inboxMessage.agentId))
        .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
        .leftJoin(user, eq(user.id, inboxMessage.userId))
        .leftJoin(task, eq(task.id, inboxItem.taskId))
        .leftJoin(addressee, eq(addressee.id, inboxItem.addresseeId))
        .where(
          or(
            ofChat(userId, agentId, chatId),
            rowId === null ? undefined : ofItemRow(userId, agentId, rowId),
          ),
        )
        .limit(1),
    ),
});

export interface LinkedMessageRead {
  readonly agentId: string;
  readonly messageId: string;
  readonly rowId: string | null;
}

export function readLinkedMessage(
  userId: string,
  read: LinkedMessageRead,
): Effect.Effect<Option.Option<LinkedMessage>, StoreFailure, Database> {
  const { agentId, messageId, rowId } = read;

  return Effect.map(findLinkedMessage({ userId, agentId, chatId: messageId, rowId }), (rows) =>
    Option.fromNullishOr(rows[0]),
  );
}
