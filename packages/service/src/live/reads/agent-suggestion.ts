import { queryBuilder } from "@repo/database/core/query";
import { agentReachableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { CHAT_AUTHOR_STORED, inboxMessage } from "@repo/database/schemas/inbox-message";
import { AGENT_SUGGESTION_READ } from "@repo/features/agent-suggestion-live";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { and, eq, isNotNull, ne, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { bindLiveRead, liveRowsStatement, WHOLE_ON_MOVE } from "../live-read-binding.js";
import { admitManagerTopics, CHAT_READS, managerChatTopics } from "./manager-chat.js";

const later = alias(inboxMessage, "later_in_thread");

const threadRootOf = sql<string>`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId})`;

function suggestionStatement(userId: string, id: string) {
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
        .innerJoin(agentTable, eq(agentTable.id, inboxMessage.agentId))
        .where(
          and(
            eq(inboxMessage.agentId, id),
            agentReachableBy(userId),
            isNotNull(inboxMessage.suggestion),
            ne(inboxMessage.suggestion, ""),
            eq(inboxMessage.author, CHAT_AUTHOR_STORED[MANAGER_CHAT_AUTHOR.AGENT]),
            notExists(laterReply),
          ),
        ),
  );
}

export const agentSuggestionRead = bindLiveRead(AGENT_SUGGESTION_READ, {
  reads: CHAT_READS,
  topics: managerChatTopics,
  statements: ({ userId, id }) => ({ suggestion: suggestionStatement(userId, id) }),
  delta: WHOLE_ON_MOVE,
  admitTopics: admitManagerTopics,
});
