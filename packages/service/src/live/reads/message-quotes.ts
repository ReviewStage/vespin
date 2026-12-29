import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { Database, queryBuilder } from "@repo/database/core/query";
import { itemScope, messageQuoteScope } from "@repo/database/core/scope";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { messageQuote } from "@repo/database/schemas/message-quote";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import {
  inboxItemSync,
  inboxMessageSync,
  messageQuoteSync,
  messagesSync,
} from "@repo/database/sync/tables";
import { MESSAGE_QUOTES_READ } from "@repo/features/message-quotes-live";
import { isUuid, Viewer } from "@repo/wire";
import { and, eq, exists, ne, not, notExists, type SQL, sql } from "drizzle-orm";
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
        .where(
          and(
            reached,
            messageQuoteScope(viewerOf(params), { agentId: params.id, messageId: params.message }),
            narrowed,
          ),
        )
        .groupBy(messageQuote.holderMessageId),
  );
}

function movedHolders(moved: SyncMoved): readonly string[] {
  return [
    ...moved.keys(messageQuoteSync, messageQuote.holderMessageId),
    ...moved.keys(inboxMessageSync, inboxMessage.id),
    ...moved.keys(inboxMessageSync, inboxMessage.chatId),
  ];
}

function itemOf(message: string): SQL | undefined {
  return and(eq(inboxMessage.itemId, inboxItem.id), eq(inboxMessage.id, message));
}

function itemHidden(params: HolderParams): SQL | undefined {
  const { message } = params;

  if (!isUuid(message)) return undefined;

  return exists(
    queryBuilder
      .select({ one: inboxItem.id })
      .from(inboxItem)
      .innerJoin(inboxMessage, itemOf(message))
      .where(not(itemScope(viewerOf(params)))),
  );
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
  const own: readonly SyncTopic[] = [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ];

  if (!isUuid(message)) return Effect.succeed(own);

  const item = Database.use((db) =>
    db
      .select({ taskId: inboxItem.taskId })
      .from(inboxItem)
      .innerJoin(inboxMessage, itemOf(message)),
  );

  return Effect.map(item, (rows): readonly SyncTopic[] => [
    ...own,
    ...rows.flatMap(({ taskId }) => (taskId === null ? [] : [[TOPIC.TASK, taskId] as const])),
  ]);
}

export const messageQuotesRead = bindLiveRead(MESSAGE_QUOTES_READ, {
  scope: {
    of: LIVE_SCOPE.AGENT,
    id: "id",
    alsoLost: (params) => itemHidden(params),
  },
  reads: [messageQuoteSync, inboxMessageSync, inboxItemSync, messagesSync],
  topics: holderTopics,
  statements: (params, reached) => ({ holders: holdersStatement(params, reached) }),
  delta: {
    anyTopic: [],
    own: {
      holders: [
        { table: messageQuoteSync, column: messageQuote.holderMessageId },
        { table: inboxMessageSync, column: inboxMessage.id },
        { table: inboxMessageSync, column: inboxMessage.chatId },
      ],
    },
    withheld: (params, moved) => ({ holders: otherHolders(params, moved) }),
    statements: (params, moved, reached) => ({
      holders: holdersStatement(
        params,
        reached,
        liveKeysIn(messageQuote.holderMessageId, movedHolders(moved)),
      ),
    }),
  },
});
