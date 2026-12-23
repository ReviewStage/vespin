import { AGENT_KIND } from "@repo/features/agent-wire";
import { keptPictureIdOf } from "@repo/features/conversation-picture-wire";
import {
  INBOX_MESSAGE_AUTHOR,
  type InboxAnswers,
  inboxAnswersSchema,
} from "@repo/features/inbox-wire";
import { chatAskMessage } from "@repo/features/manager-chat-ask";
import {
  type ManagerChatAttachment,
  managerChatAttachmentSchema,
} from "@repo/features/manager-chat-live";
import {
  SENT_PLACE,
  type SentFile,
  type SentPlace,
  sentFileSchema,
} from "@repo/features/sent-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { Effect, Order, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { attachment } from "../schemas/attachment.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { messages } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { MESSAGE_SENDER } from "../storage-vocabulary.js";
import { InstantColumnSchema } from "./columns.js";
import { messageAttachments } from "./message-attachments.js";
import { agentVisibleTo } from "./workspace-store.js";

const TranscriptFilePartSchema = Schema.Struct({
  name: Schema.String,
  mediaType: Schema.String,
  providerMetadata: Schema.optionalKey(Schema.Json),
});

const SentRowSchema = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  sentAt: InstantColumnSchema,
  agentId: Schema.String,
  agentKind: Schema.String,
  agentTitle: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  taskName: Schema.NullOr(Schema.String),
  itemId: Schema.NullOr(Schema.String),
  itemKey: Schema.NullOr(Schema.String),
  itemTitle: Schema.NullOr(Schema.String),
  chatId: Schema.NullOr(Schema.String),
  threadRoot: Schema.NullOr(Schema.String),
  answers: Schema.NullOr(inboxAnswersSchema),
  attachments: Schema.Array(managerChatAttachmentSchema),
  itemFiles: Schema.Array(sentFileSchema),
});

const TranscriptRowSchema = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  sentAt: InstantColumnSchema,
  agentId: Schema.String,
  agentTitle: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  taskName: Schema.NullOr(Schema.String),
  fileParts: Schema.Array(TranscriptFilePartSchema),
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
  readonly answers: InboxAnswers | null;
  readonly files: readonly SentFile[];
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
          agentKind: agentTable.kind,
          agentTitle: agentTable.title,
          taskId: agentTable.taskId,
          taskName: task.name,
          itemId: inboxMessage.itemId,
          itemKey: inboxItem.key,
          itemTitle: inboxItem.title,
          chatId: inboxMessage.chatId,
          threadRoot: inboxMessage.threadRoot,
          answers: inboxMessage.answers,
          attachments: messageAttachments(inboxMessage.id),
          itemFiles: sql<unknown>`coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(${attachment.name}, ${attachment.contentType}), 'mediaType', ${attachment.contentType}, 'pictureId', ${attachment.id}) order by ${attachment.position}) from ${attachment} where ${attachment.inboxMessageId} = ${inboxMessage.id}), '[]'::jsonb)`,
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
          fileParts: sql<unknown>`coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(part ->> 'filename', part ->> 'mediaType', ''), 'mediaType', coalesce(part ->> 'mediaType', ''), 'providerMetadata', part -> 'providerMetadata')) from jsonb_array_elements(${messages.parts}) as part where part ->> 'type' = 'file' and part ->> 'mediaType' is not null), '[]'::jsonb)`,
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

function chatSentFiles(attachments: readonly ManagerChatAttachment[]): readonly SentFile[] {
  return attachments.map(
    (file): SentFile =>
      "id" in file
        ? {
            name: file.name ?? file.caption ?? file.mediaType,
            mediaType: file.mediaType,
            pictureId: file.id,
          }
        : { name: file.name, mediaType: file.mediaType },
  );
}

function transcriptSentFiles(
  parts: readonly (typeof TranscriptFilePartSchema.Type)[],
): readonly SentFile[] {
  return parts.map((part): SentFile => {
    const pictureId = keptPictureIdOf(part.providerMetadata);

    return pictureId === undefined
      ? { name: part.name, mediaType: part.mediaType }
      : { name: part.name, mediaType: part.mediaType, pictureId };
  });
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
      ...lines.map(({ attachments, itemFiles, agentKind, itemKey, ...row }) => {
        const askMessage =
          agentKind === AGENT_KIND.MANAGER && itemKey !== null
            ? chatAskMessage({ key: itemKey })
            : undefined;

        return {
          ...row,
          place: row.itemId === null ? SENT_PLACE.CHAT : SENT_PLACE.ITEM,
          threadRoot: row.threadRoot ?? askMessage ?? null,
          files:
            row.itemId !== null && itemFiles.length > 0 ? itemFiles : chatSentFiles(attachments),
        };
      }),
      ...transcript.map(({ fileParts, ...row }) => ({
        ...row,
        text: row.text.trim(),
        place: SENT_PLACE.TRANSCRIPT,
        itemId: null,
        itemTitle: null,
        chatId: null,
        threadRoot: null,
        answers: null,
        files: transcriptSentFiles(fileParts),
      })),
    ];

    return said.toSorted(newestFirst).slice(0, limit);
  });
}
