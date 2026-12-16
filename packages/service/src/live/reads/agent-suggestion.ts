import { queryBuilder } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { turns } from "@repo/database/schemas/storage";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  taskSync,
  turnsSync,
} from "@repo/database/sync/tables";
import { AGENT_SUGGESTION_READ } from "@repo/features/agent-suggestion-live";
import { TURN_STATUS } from "@repo/wire";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement, WHOLE_ON_MOVE } from "../live-read-binding.js";

const newer = alias(turns, "newer_turn");

function suggestionStatement(userId: string, id: string) {
  const newest = queryBuilder
    .select({ id: newer.id })
    .from(newer)
    .where(and(eq(newer.conversationId, turns.conversationId), eq(newer.userId, turns.userId)))
    .orderBy(desc(newer.queuedAt), desc(newer.id))
    .limit(1);

  return liveRowsStatement(
    AGENT_SUGGESTION_READ.parts.suggestion,
    { ordered: false, columns: { turnId: turns.id, text: sql<string>`${turns.suggestion}` } },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(turns)
        .innerJoin(
          agentTable,
          and(
            eq(agentTable.conversationId, turns.conversationId),
            eq(agentTable.userId, turns.userId),
          ),
        )
        .where(
          and(
            eq(agentTable.id, id),
            agentVisibleTo(userId),
            eq(turns.status, TURN_STATUS.SETTLED),
            isNotNull(turns.suggestion),
            eq(turns.id, newest),
          ),
        ),
  );
}

export const agentSuggestionRead = bindLiveRead(AGENT_SUGGESTION_READ, {
  reads: [
    turnsSync,
    agentSync,
    taskSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
  ],
  topics: ({ userId, id, taskId }) => [
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
    ...(taskId === "" ? [] : [[TOPIC.TASK, taskId] as const]),
  ],
  statements: ({ userId, id }) => ({ suggestion: suggestionStatement(userId, id) }),
  delta: WHOLE_ON_MOVE,
  serve: ({ userId, id }) =>
    Effect.flatMap(hostedStoreOrUnavailable(readVisibleAgent(userId, id)), (agent) =>
      Option.isNone(agent)
        ? Effect.fail(HOSTED_REFUSAL.NOT_FOUND)
        : Effect.succeed({ taskId: agent.value.taskId ?? "" }),
    ),
});
