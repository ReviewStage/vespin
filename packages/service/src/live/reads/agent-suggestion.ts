import { liveKeysIn } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { inboxMessageSync } from "@repo/database/sync/tables";
import { AGENT_SUGGESTION_READ } from "@repo/features/agent-suggestion-live";
import { and, eq, isNotNull, ne, notExists, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { SyncMoved } from "../../sync/live-query.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { managerChatTopics } from "./manager-chat.js";

const later = alias(inboxMessage, "later_in_thread");

const threadRootOf = sql<string>`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})`;

function suggestionStatement(id: string, reached: SQL, narrowed?: SQL) {
  const laterReply = queryBuilder
    .select({ id: later.id })
    .from(later)
    .where(
      and(
        eq(later.agentId, inboxMessage.agentId),
        eq(later.threadRoot, threadRootOf),
        sql`${later.seq} > ${inboxMessage.seq}`,
      ),
    );

  return liveRowsStatement(
    AGENT_SUGGESTION_READ.parts.suggestion,
    {
      ordered: false,
      columns: {
        threadRoot: threadRootOf,
        text: sql<string>`${inboxMessage.suggestion}`,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(inboxMessage)
        .where(
          and(
            eq(inboxMessage.agentId, id),
            reached,
            isNotNull(inboxMessage.suggestion),
            ne(inboxMessage.suggestion, ""),
            notExists(laterReply),
            narrowed,
          ),
        ),
  );
}

function movedThreads(moved: SyncMoved): SQL {
  return liveKeysIn(threadRootOf, [
    ...moved.keys(inboxMessageSync, inboxMessage.threadRoot),
    ...moved.keys(inboxMessageSync, inboxMessage.chatId),
  ]);
}

export const agentSuggestionRead = bindLiveRead(AGENT_SUGGESTION_READ, {
  scope: { of: LIVE_SCOPE.MANAGER, id: "id" },
  reads: [inboxMessageSync],
  homeTopics: managerChatTopics,
  statements: ({ id }, reached) => ({ suggestion: suggestionStatement(id, reached) }),
  delta: {
    anyTopic: [],
    own: {
      suggestion: [
        { table: inboxMessageSync, column: inboxMessage.threadRoot },
        { table: inboxMessageSync, column: inboxMessage.chatId },
      ],
    },
    statements: ({ id }, moved, reached) => ({
      suggestion: suggestionStatement(id, reached, movedThreads(moved)),
    }),
  },
});
