import { AGENT_TOOL } from "@repo/features/agent-tools";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { WireValueSchema } from "@repo/wire";
import type { CreatingCall } from "@repo/wire/messages";
import { toolPartName, toolPartType } from "@repo/wire/ui-messages";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { ScopedDatabaseSchema } from "../core/member-database.js";
import type { DatabaseServices, StoreFailure } from "../core/query.js";
import type { ScopedDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { messagePart } from "../schemas/message-part.js";
import { slackChatMessage } from "../schemas/slack-installation.js";
import { messages, turns } from "../schemas/storage.js";
import type { LinkedMessageRead } from "./message-previews.js";

const writingTurn = sql`coalesce(${inboxMessage.turnId}, (
  select ${turns.id} from ${turns}
  where ${turns.conversationId} = ${agentTable.conversationId} and ${turns.startedAt} <= ${inboxMessage.createdAt}
  order by ${turns.startedAt} desc limit 1
))`;

const output = sql`(${messagePart.part} -> 'output')`;

const answersChatMessage = and(
  sql`${output} ->> 'message_id' = ${inboxMessage.chatId}`,
  sql`${messagePart.part} ->> 'type' <> ${toolPartType(AGENT_TOOL.EDIT_CHAT)}`,
);

const answersInboxThread = and(
  sql`${output} #>> '{thread,id}' = ${inboxMessage.itemId}::text`,
  sql`${output} #>> '{thread,thread,-1,text}' = ${inboxMessage.text}`,
);

const answersSlackPost = sql`exists (
  select 1 from ${slackChatMessage}
  where ${slackChatMessage.agentId} = ${inboxMessage.agentId}
    and ${slackChatMessage.chatId} = ${inboxMessage.chatId}
    and ${slackChatMessage.channelId} = ${output} ->> 'channelId'
    and ${slackChatMessage.ts} = ${output} ->> 'ts'
)`;

const findCreatingPart = SqlSchema.findOneOption({
  Request: Schema.Struct({
    db: ScopedDatabaseSchema,
    agentId: Schema.String,
    chatId: Schema.String,
    rowId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ type: Schema.String, input: WireValueSchema }),
  execute: ({ db, agentId, chatId, rowId }) =>
    db
      .selectAgents(
        {
          type: sql<string>`${messagePart.part} ->> 'type'`,
          input: sql<unknown>`${messagePart.part} -> 'input'`,
        },
        and(
          eq(agentTable.id, agentId),
          eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.AGENT),
          inArray(
            inboxMessage.id,
            db.selectInboxMessages(
              { id: inboxMessage.id },
              or(
                and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, chatId)),
                rowId === null ? undefined : eq(inboxMessage.id, rowId),
              ),
            ),
          ),
          or(answersChatMessage, answersInboxThread, answersSlackPost),
        ),
      )
      .innerJoin(
        inboxMessage,
        eq(
          agentTable.id,
          sql`coalesce(${inboxMessage.agentId}, (select ${inboxItem.agentId} from ${inboxItem} where ${inboxItem.id} = ${inboxMessage.itemId}))`,
        ),
      )
      .innerJoin(
        messages,
        and(
          eq(messages.conversationId, agentTable.conversationId),
          eq(messages.clientId, sql`${writingTurn}::text`),
        ),
      )
      .innerJoin(messagePart, eq(messagePart.messageId, messages.id))
      .orderBy(asc(messagePart.place))
      .limit(1),
});

export function readCreatingCall(
  db: ScopedDatabase,
  { agentId, messageId, rowId }: LinkedMessageRead,
): Effect.Effect<Option.Option<CreatingCall>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findCreatingPart({ db, agentId, chatId: messageId, rowId }),
    Option.flatMap(({ type, input }) =>
      Option.map(Option.fromNullishOr(toolPartName(type)), (tool) => ({ tool, input })),
    ),
  );
}
