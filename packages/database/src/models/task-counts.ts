import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { Effect } from "effect";
import type { DatabaseServices, StoreFailure } from "../core/query.js";
import type { ScopedDatabase } from "../core/scoped-db.js";
import { agentTable } from "../schemas/agent.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { PULL_REQUEST_IDENTITY } from "./agent-pull-requests.js";
import { agentAtWork } from "./turn-standing.js";

export interface TaskCounts {
  readonly openPrCount: number;
  readonly activeAgentCount: number;
}

export const NO_TASK_COUNTS: TaskCounts = { openPrCount: 0, activeAgentCount: 0 };

export function readTaskCounts(
  db: ScopedDatabase,
  taskIds: readonly string[],
): Effect.Effect<ReadonlyMap<string, TaskCounts>, StoreFailure, DatabaseServices> {
  if (taskIds.length === 0) return Effect.succeed(new Map());

  const openPrCount = sql<number>`(count(distinct ${PULL_REQUEST_IDENTITY}) filter (where ${isNotNull(agentPullRequest.agentId)}))::int`;
  const activeAgentCount = sql<number>`(count(distinct ${agentTable.id}) filter (where ${and(isNull(agentTable.archivedAt), agentAtWork())}))::int`;

  return Effect.map(
    db
      .selectAgents(
        { taskId: agentTable.taskId, openPrCount, activeAgentCount },
        inArray(agentTable.taskId, [...taskIds]),
      )
      .leftJoin(
        agentPullRequest,
        and(
          eq(agentPullRequest.agentId, agentTable.id),
          inArray(agentPullRequest.state, [PULL_REQUEST_STATE.OPEN, PULL_REQUEST_STATE.DRAFT]),
        ),
      )
      .groupBy(agentTable.taskId),
    (rows) =>
      new Map(rows.flatMap(({ taskId, ...counts }) => (taskId === null ? [] : [[taskId, counts]]))),
  );
}
