import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { MESSAGE_CHANNEL } from "@repo/wire";
import { eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { user } from "../schemas/auth.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { messages } from "../schemas/storage.js";
import { InstantColumnSchema } from "./columns.js";
import { inboxMessageReachableBy } from "./inbox-message-reach.js";

const LinkedMessageSchema = Schema.Struct({
  author: Schema.Literals(Object.values(INBOX_MESSAGE_AUTHOR)),
  userId: Schema.NullOr(Schema.String),
  authorName: Schema.NullOr(Schema.String),
  authorPicture: Schema.NullOr(Schema.String),
  text: Schema.String,
  createdAt: InstantColumnSchema,
  threadTitle: Schema.NullOr(Schema.String),
  itemId: Schema.NullOr(Schema.String),
  chatId: Schema.NullOr(Schema.String),
});

export type LinkedMessage = typeof LinkedMessageSchema.Type;

const LinkedMessageKeySchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  chatId: Schema.String,
  rowId: Schema.NullOr(Schema.String),
});

const slackLinePicture = sql<string | null>`case when ${inboxMessage.userId} is null then (
  select nullif(${messages.metadata} ->> 'by_avatar', '') from ${messages}
  where ${messages.id} = ${inboxMessage.lineId}
    and ${messages.metadata} ->> 'channel' = ${MESSAGE_CHANNEL.SLACK}
    and ${messages.metadata} ->> 'by' is not null
) end`;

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
          authorPicture: sql<string | null>`case
            when ${inboxMessage.slackAuthor} is not null then ${inboxMessage.slackAuthor} ->> 'picture'
            else ${slackLinePicture}
          end`,
          text: inboxMessage.text,
          createdAt: inboxMessage.createdAt,
          threadTitle: inboxItem.title,
          itemId: inboxMessage.itemId,
          chatId: inboxMessage.chatId,
        })
        .from(inboxMessage)
        .leftJoin(agentTable, eq(agentTable.id, inboxMessage.agentId))
        .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
        .leftJoin(user, eq(user.id, inboxMessage.userId))
        .where(inboxMessageReachableBy(userId, { agentId, chatId, rowId }))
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
