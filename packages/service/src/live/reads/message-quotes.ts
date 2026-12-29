import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { Database, queryBuilder } from "@repo/database/core/query";
import { messageQuoteScope, quoteHolderScope } from "@repo/database/core/scope";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { messageQuote } from "@repo/database/schemas/message-quote";
import { task } from "@repo/database/schemas/task";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  inboxItemSync,
  inboxMessageSync,
  messageQuoteSync,
  messagesSync,
  taskSync,
} from "@repo/database/sync/tables";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { MESSAGE_QUOTES_READ } from "@repo/features/message-quotes-live";
import { isUuid, Viewer } from "@repo/wire";
import { and, eq, exists, ne, not, notExists, or, type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";

const viewerOf = ({ userId }: Pick<HolderParams, "userId">) => Viewer.cases.Member.make({ userId });

interface HolderParams {
  readonly userId: string;
  readonly id: string;
  readonly message: string;
}

type HolderRow = (typeof MESSAGE_QUOTES_READ.parts.holders.row)["Encoded"];

function holdersStatement(params: HolderParams, reached: SQL, narrowed?: SQL) {
  return liveRowsStatement(
    MESSAGE_QUOTES_READ.parts.holders,
    {
      columns: {
        holderMessageId: messageQuote.holderMessageId,
        quotes: sql<HolderRow["quotes"]>`jsonb_agg(jsonb_build_object(
          'agentId', ${messageQuote.agentId},
          'messageId', ${messageQuote.messageId},
          'preview', ${messageQuote.preview}
        ) order by ${messageQuote.agentId}, ${messageQuote.messageId})`,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(messageQuote)
        .where(and(reached, messageQuoteScope(viewerOf(params), holderOf(params)), narrowed))
        .groupBy(messageQuote.holderMessageId),
  );
}

function movedHolders(moved: SyncMoved): readonly string[] {
  return moved.keys(messageQuoteSync, messageQuote.holderMessageId);
}

function holderPlaceMoved({ message }: HolderParams, moved: SyncMoved): SQL | undefined {
  if (!isUuid(message)) return undefined;

  return exists(
    queryBuilder
      .select({ one: inboxItem.id })
      .from(inboxItem)
      .innerJoin(inboxMessage, eq(inboxMessage.itemId, inboxItem.id))
      .where(
        and(
          eq(inboxMessage.id, message),
          or(
            liveKeysIn(inboxItem.id, moved.keys(inboxItemSync, inboxItem.id)),
            liveKeysIn(inboxItem.taskId, moved.keys(taskSync, task.id)),
          ),
        ),
      ),
  );
}

function holderOf({ id, message }: HolderParams): LinkedMessageKey {
  return { agentId: id, messageId: message };
}

function holderLost(params: HolderParams, moved: SyncMoved): SQL {
  return moved.keys(inboxMessageSync, inboxMessage.id).includes(params.message)
    ? sql`true`
    : not(quoteHolderScope(viewerOf(params), holderOf(params)));
}

function otherHolders({ message }: HolderParams, moved: SyncMoved) {
  const inChat = queryBuilder
    .select({ one: inboxMessage.id })
    .from(inboxMessage)
    .where(and(eq(inboxMessage.id, message), sql`${inboxMessage.chatId} = moved.id`));

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`moved.id`.as("id") })
      .from(
        sql`jsonb_array_elements_text(${JSON.stringify(movedHolders(moved))}::jsonb) as moved(id)`,
      )
      .where(and(ne(sql`moved.id`, message), isUuid(message) ? notExists(inChat) : undefined)),
  );
}

function holderTopics({ userId, id, message }: HolderParams) {
  const named = isUuid(message) ? eq(inboxMessage.id, message) : sql`false`;

  const places = Database.use((db) =>
    db
      .select({ conversationId: agentTable.conversationId, taskId: inboxItem.taskId })
      .from(agentTable)
      .leftJoin(inboxMessage, named)
      .leftJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
      .where(eq(agentTable.id, id)),
  );

  return Effect.map(places, (rows): readonly SyncTopic[] => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
    ...rows.flatMap(({ conversationId, taskId }): readonly SyncTopic[] => [
      ...(conversationId === null ? [] : [[TOPIC.CONVERSATION, conversationId] as const]),
      ...(taskId === null ? [] : [[TOPIC.TASK, taskId] as const]),
    ]),
  ]);
}

export const messageQuotesRead = bindLiveRead(MESSAGE_QUOTES_READ, {
  scope: {
    of: LIVE_SCOPE.AGENT,
    id: "id",
    alsoLost: holderLost,
  },
  reads: [messageQuoteSync, inboxMessageSync, inboxItemSync, messagesSync],
  topics: holderTopics,
  statements: (params, reached) => ({ holders: holdersStatement(params, reached) }),
  delta: {
    anyTopic: [],
    own: {
      holders: [{ table: messageQuoteSync, column: messageQuote.holderMessageId }],
    },
    withheld: (params, moved) => ({ holders: otherHolders(params, moved) }),
    statements: (params, moved, reached) => ({
      holders: holdersStatement(
        params,
        reached,
        or(
          liveKeysIn(messageQuote.holderMessageId, movedHolders(moved)),
          holderPlaceMoved(params, moved),
        ),
      ),
    }),
  },
});
