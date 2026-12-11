import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { SENT_PLACE, type SentPlace } from "@repo/features/sent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { Effect, Order, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { messages } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";
import { InstantColumnSchema } from "./columns.js";
import { agentVisibleTo } from "./workspace-store.js";

const SentRowSchema = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  sentAt: InstantColumnSchema,
  agentId: Schema.String,
  agentTitle: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  taskName: Schema.NullOr(Schema.String),
  itemId: Schema.NullOr(Schema.String),
  itemTitle: Schema.NullOr(Schema.String),
  chatId: Schema.NullOr(Schema.String),
  threadRoot: Schema.NullOr(Schema.String),
});

const TranscriptRowSchema = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  sentAt: InstantColumnSchema,
  agentId: Schema.String,
  agentTitle: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  taskName: Schema.NullOr(Schema.String),
});

export interface SentMessage {
  readonly id: string;
  readonly place: SentPlace;
  readonly text: string;
  readonly sentAt: Date;
  readonly agentId: string;
  readonly agentTitle: string | null;
  readonly taskId: string | null;
  readonly taskName: string | null;
  readonly itemId: string | null;
  readonly itemTitle: string | null;
  readonly chatId: string | null;
  readonly threadRoot: string | null;
}

const SentRequestSchema = Schema.Struct({
  userId: Schema.String,
  workspaceId: Schema.String,
  limit: Schema.Number,
});

const findSentLines = SqlSchema.findAll({
  Request: SentRequestSchema,
  Result: SentRowSchema,
  execute: ({ userId, workspaceId, limit }) =>
    Database.use((db) =>
      db
        .select({
          id: inboxMessage.id,
          text: inboxMessage.text,
          sentAt: inboxMessage.createdAt,
          agentId: agentTable.id,
          agentTitle: agentTable.title,
          taskId: agentTable.taskId,
          taskName: task.name,
          itemId: inboxMessage.itemId,
          itemTitle: inboxItem.title,
          chatId: inboxMessage.chatId,
          threadRoot: inboxMessage.threadRoot,
        })
        .from(inboxMessage)
        .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
        .innerJoin(
          agentTable,
          eq(agentTable.id, sql`coalesce(${inboxMessage.agentId}, ${inboxItem.agentId})`),
        )
        .leftJoin(task, eq(task.id, agentTable.taskId))
        .where(
          and(
            eq(inboxMessage.userId, userId),
            eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
            isNull(inboxMessage.slackAuthor),
            sql`${inboxMessage.text} <> ''`,
            eq(agentTable.organizationId, workspaceId),
            agentVisibleTo(userId),
          ),
        )
        .orderBy(desc(inboxMessage.createdAt))
        .limit(limit),
    ),
});

const findSentTranscriptLines = SqlSchema.findAll({
  Request: SentRequestSchema,
  Result: TranscriptRowSchema,
  execute: ({ userId, workspaceId, limit }) =>
    Database.use((db) =>
      db
        .select({
          id: messages.id,
          text: sql<string>`coalesce((select string_agg(part ->> 'text', E'\n') from jsonb_array_elements(${messages.parts}) as part where part ->> 'type' = 'text'), '')`,
          sentAt: messages.createdAt,
          agentId: agentTable.id,
          agentTitle: agentTable.title,
          taskId: agentTable.taskId,
          taskName: task.name,
        })
        .from(messages)
        .innerJoin(agentTable, eq(agentTable.conversationId, messages.conversationId))
        .leftJoin(task, eq(task.id, agentTable.taskId))
        .where(
          and(
            eq(messages.senderUserId, userId),
            eq(messages.sender, MESSAGE_SENDER.MEMBER),
            eq(messages.role, MESSAGE_ROLE.USER),
            isNull(messages.withdrawnAt),
            ne(agentTable.kind, AGENT_KIND.MANAGER),
            eq(agentTable.organizationId, workspaceId),
            agentVisibleTo(userId),
            sql`not exists (select 1 from ${inboxMessage} where ${inboxMessage.agentId} = ${agentTable.id} and ${inboxMessage.lineId} = ${messages.id})`,
          ),
        )
        .orderBy(desc(messages.createdAt))
        .limit(limit),
    ),
});

function placeOf(row: typeof SentRowSchema.Type): SentPlace {
  return row.itemId === null ? SENT_PLACE.CHAT : SENT_PLACE.ITEM;
}

const newestFirst = Order.mapInput(Order.Number, (sent: SentMessage) => -sent.sentAt.getTime());

export function listSentMessages(
  userId: string,
  workspaceId: string,
  limit: number,
): Effect.Effect<readonly SentMessage[], StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const asked = { userId, workspaceId, limit };
    const lines = yield* findSentLines(asked);
    const transcript = yield* findSentTranscriptLines(asked);

    const said: readonly SentMessage[] = [
      ...lines.map((row) => ({ ...row, place: placeOf(row) })),
      ...transcript.flatMap((row) => {
        const text = row.text.trim();

        return text === ""
          ? []
          : [
              {
                ...row,
                text,
                place: SENT_PLACE.TRANSCRIPT,
                itemId: null,
                itemTitle: null,
                chatId: null,
                threadRoot: null,
              },
            ];
      }),
    ];

    return said.toSorted(newestFirst).slice(0, limit);
  });
}
