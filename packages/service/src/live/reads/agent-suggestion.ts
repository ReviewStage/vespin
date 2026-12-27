import { queryBuilder } from "@repo/database/core/query";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { AGENT_SUGGESTION_READ } from "@repo/features/agent-suggestion-live";
import { and, eq, isNotNull, ne, notExists, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { bindLiveRead, liveRowsStatement, WHOLE_ON_MOVE } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { CHAT_READS, managerChatTopics } from "./manager-chat.js";

const later = alias(inboxMessage, "later_in_thread");

const threadRootOf = sql<string>`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})`;

function suggestionStatement(id: string, reached: SQL) {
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
          ),
        ),
  );
}

export const agentSuggestionRead = bindLiveRead(AGENT_SUGGESTION_READ, {
  scope: { of: LIVE_SCOPE.MANAGER, id: "id" },
  reads: CHAT_READS,
  homeTopics: managerChatTopics,
  statements: ({ id }, reached) => ({ suggestion: suggestionStatement(id, reached) }),
  delta: WHOLE_ON_MOVE,
});
