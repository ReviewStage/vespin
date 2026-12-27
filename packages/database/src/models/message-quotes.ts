import {
  type LinkedMessageKey,
  type MessagePreview,
  messagePreviewSchema,
} from "@repo/features/message-preview-wire";
import { isUuid } from "@repo/wire";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, queryBuilder, type StoreFailure } from "../core/query.js";
import { queuedMessage } from "../schemas/agent-queue.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { messageQuote } from "../schemas/message-quote.js";
import { readLinkedAgentLine, readLinkedMessage } from "./message-previews.js";

const QuoteKeySchema = Schema.Struct({
  holderAgentId: Schema.String,
  holderMessageId: Schema.String,
  agentId: Schema.String,
  messageId: Schema.String,
});

const QuoteWriteSchema = Schema.Struct({
  ...QuoteKeySchema.fields,
  preview: messagePreviewSchema,
  createdAt: Schema.Date,
});

const insertQuotes = SqlSchema.void({
  Request: Schema.Struct({ rows: Schema.Array(QuoteWriteSchema) }),
  execute: ({ rows }) =>
    Database.use((db) =>
      db
        .insert(messageQuote)
        .values([...rows])
        .onConflictDoNothing(),
    ),
});

const findQuote = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...QuoteKeySchema.fields,
    holderChatId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ preview: messagePreviewSchema }),
  execute: ({ holderAgentId, holderMessageId, holderChatId, agentId, messageId }) =>
    Database.use((db) =>
      db
        .select({ preview: messageQuote.preview })
        .from(messageQuote)
        .where(
          and(
            eq(messageQuote.holderAgentId, holderAgentId),
            inArray(messageQuote.holderMessageId, [
              holderMessageId,
              holderChatId ?? holderMessageId,
            ]),
            eq(messageQuote.agentId, agentId),
            eq(messageQuote.messageId, messageId),
          ),
        )
        .limit(1),
    ),
});

const deleteChatThreadQuotes = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, roots: Schema.Array(Schema.String) }),
  execute: ({ agentId, roots }) =>
    Database.use((db) =>
      db.delete(messageQuote).where(
        and(
          eq(messageQuote.holderAgentId, agentId),
          inArray(
            messageQuote.holderMessageId,
            queryBuilder
              .select({ id: sql<string>`${inboxMessage.chatId}` })
              .from(inboxMessage)
              .where(
                and(
                  eq(inboxMessage.agentId, agentId),
                  or(
                    inArray(inboxMessage.chatId, [...roots]),
                    inArray(inboxMessage.threadRoot, [...roots]),
                  ),
                ),
              ),
          ),
        ),
      ),
    ),
});

const deleteItemQuotes = SqlSchema.void({
  Request: Schema.Struct({ itemId: Schema.String, clientKey: Schema.String }),
  execute: ({ itemId, clientKey }) =>
    Database.use((db) =>
      db.delete(messageQuote).where(
        and(
          eq(
            messageQuote.holderAgentId,
            queryBuilder
              .select({ agentId: inboxItem.agentId })
              .from(inboxItem)
              .where(eq(inboxItem.id, itemId)),
          ),
          inArray(
            messageQuote.holderMessageId,
            queryBuilder
              .select({ id: sql<string>`${inboxMessage.id}::text` })
              .from(inboxMessage)
              .where(and(eq(inboxMessage.itemId, itemId), eq(inboxMessage.clientKey, clientKey))),
          ),
        ),
      ),
    ),
});

const deleteHeldQuotes = SqlSchema.void({
  Request: Schema.Struct({ agentId: Schema.String, queuedId: Schema.String }),
  execute: ({ agentId, queuedId }) =>
    Database.use((db) =>
      db.delete(messageQuote).where(
        and(
          eq(messageQuote.holderAgentId, agentId),
          eq(
            messageQuote.holderMessageId,
            queryBuilder
              .select({ chatId: sql<string>`${queuedMessage.line} -> 'chat' ->> 'id'` })
              .from(queuedMessage)
              .where(and(eq(queuedMessage.agentId, agentId), eq(queuedMessage.id, queuedId))),
          ),
        ),
      ),
    ),
});

export const readThreadMessageHolder = SqlSchema.findOneOption({
  Request: Schema.Struct({ itemId: Schema.String, clientKey: Schema.String }),
  Result: Schema.Struct({ messageId: Schema.String, agentId: Schema.String }),
  execute: ({ itemId, clientKey }) =>
    Database.use((db) =>
      db
        .select({ messageId: inboxMessage.id, agentId: inboxItem.agentId })
        .from(inboxMessage)
        .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
        .where(and(eq(inboxMessage.itemId, itemId), eq(inboxMessage.clientKey, clientKey))),
    ),
});

export interface MessageQuoteWrite {
  readonly holder: LinkedMessageKey;
  readonly linked: LinkedMessageKey;
  readonly preview: MessagePreview;
}

export function keepMessageQuotes(
  quotes: readonly MessageQuoteWrite[],
  now: Date,
): Effect.Effect<void, StoreFailure, Database> {
  if (quotes.length === 0) return Effect.void;

  return insertQuotes({
    rows: quotes.map(({ holder, linked, preview }) => ({
      holderAgentId: holder.agentId,
      holderMessageId: holder.messageId,
      agentId: linked.agentId,
      messageId: linked.messageId,
      preview,
      createdAt: now,
    })),
  });
}

export function readMessageQuote(
  userId: string,
  quote: { readonly holder: LinkedMessageKey; readonly linked: LinkedMessageKey },
): Effect.Effect<Option.Option<MessagePreview>, StoreFailure, Database> {
  const { holder, linked } = quote;

  return Effect.gen(function* () {
    const read = yield* readLinkedMessage(userId, {
      agentId: holder.agentId,
      messageId: holder.messageId,
      rowId: isUuid(holder.messageId) ? holder.messageId : null,
    });

    if (Option.isNone(read) && Option.isNone(yield* readLinkedAgentLine(userId, holder))) {
      return Option.none();
    }

    const found = yield* findQuote({
      holderAgentId: holder.agentId,
      holderMessageId: holder.messageId,
      holderChatId: Option.isSome(read) ? read.value.chatId : null,
      agentId: linked.agentId,
      messageId: linked.messageId,
    });

    return Option.map(found, (row) => row.preview);
  });
}

export function deleteChatThreadsQuotes(
  agentId: string,
  roots: readonly string[],
): Effect.Effect<void, StoreFailure, Database> {
  if (roots.length === 0) return Effect.void;

  return deleteChatThreadQuotes({ agentId, roots });
}

export function deleteThreadMessageQuotes(target: {
  readonly itemId: string;
  readonly clientKey: string;
}): Effect.Effect<void, StoreFailure, Database> {
  return deleteItemQuotes({ itemId: target.itemId, clientKey: target.clientKey });
}

export function deleteQueuedSendQuotes(
  agentId: string,
  queuedId: string,
): Effect.Effect<void, StoreFailure, Database> {
  return deleteHeldQuotes({ agentId, queuedId });
}
