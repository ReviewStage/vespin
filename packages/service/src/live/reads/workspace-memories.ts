import { queryBuilder } from "@repo/database/core/query";
import {
  MEMORY_SCOPE,
  type MemoryScope,
  WORKSPACE_MEMORIES,
} from "@repo/database/models/memory-store";
import { agentVisibleTo, managingRole } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member, user } from "@repo/database/schemas/auth";
import { memory, memoryRecall } from "@repo/database/schemas/memory";
import { task } from "@repo/database/schemas/task";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerEveryoneSync,
  managerMemberSync,
  memoryRecallSync,
  memorySync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { memorySummaryOf, WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import { MEMORY_RECALL_WINDOW_DAYS } from "@repo/features/memory-wire";
import { and, eq, exists, gte, isNull, or, type SQL, sql } from "drizzle-orm";
import { Duration } from "effect";
import { instantParam } from "../../sync/live-param.js";
import { liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { type ServeArgs, serveRows } from "../serve.js";

const RECALL_WINDOW = Duration.days(MEMORY_RECALL_WINDOW_DAYS);

function recallsSince(opens: Date) {
  return sql<number>`(${queryBuilder
    .select({ recalls: sql`count(*)::int` })
    .from(memoryRecall)
    .where(and(eq(memoryRecall.memoryId, memory.id), gte(memoryRecall.recalledAt, opens)))})`;
}

const LAST_RECALLED_AT = sql<number | null>`floor(extract(epoch from ((${queryBuilder
  .select({ latest: sql`max(${memoryRecall.recalledAt})` })
  .from(memoryRecall)
  .where(eq(memoryRecall.memoryId, memory.id))}) at time zone 'UTC')) * 1000)::float8`;

function forgettableBy(readerId: string, workspaceId: string) {
  const manages = exists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(
        and(eq(member.organizationId, workspaceId), eq(member.userId, readerId), managingRole()),
      ),
  );

  return sql<boolean>`coalesce(${or(eq(memory.userId, readerId), manages)}, false)`;
}

interface MemoriesAsked {
  readonly workspaceId: string;
  readonly scope: MemoryScope;
}

function inScope(userId: string, scope: MemoryScope): SQL | undefined {
  if (scope.kind === MEMORY_SCOPE.WORKSPACE) return isNull(memory.managerId);

  const ofManager = and(
    eq(memory.managerId, scope.managerId),
    exists(
      queryBuilder
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.id, scope.managerId), agentVisibleTo(userId))),
    ),
  );

  return scope.kind === MEMORY_SCOPE.MANAGER ? ofManager : or(isNull(memory.managerId), ofManager);
}

export const workspaceMemoriesServed = serveRows(
  WORKSPACE_MEMORIES_READ,
  (
    db,
    {
      userId,
      input: { workspaceId, scope },
      served: { recalledSince },
    }: ServeArgs<MemoriesAsked, typeof WORKSPACE_MEMORIES_READ>,
  ) =>
    (ordered) => ({
      memories: liveRowsStatement(
        WORKSPACE_MEMORIES_READ.parts.memories,
        {
          ordered,
          columns: {
            id: memory.id,
            text: memory.text,
            keeperId: memory.userId,
            keeperName: sql<string | null>`${user.name}`,
            forgettable: forgettableBy(userId, workspaceId),
            sourceAgentId: outerJoined(agentTable.id),
            sourceMessageId: sql<
              string | null
            >`case when ${agentTable.id} is not null then ${memory.messageId} end`,
            sourceTaskId: outerJoined(task.id),
            sourceTaskName: outerJoined(task.name),
            sourceManagerName: sql<
              string | null
            >`case when ${agentTable.kind} = ${AGENT_KIND.MANAGER} and ${agentTable.taskId} is null then coalesce(${agentTable.title}, ${agentTable.model}) end`,
            recalls30d: recallsSince(instantParam(recalledSince)),
            lastRecalledAt: LAST_RECALLED_AT,
            pinned: sql<boolean>`${memory.pinnedAt} is not null`,
          },
          instants: { createdAt: memory.createdAt, updatedAt: memory.updatedAt },
        },
        (selection) =>
          db
            .selectMemories(
              selection,
              and(eq(memory.organizationId, workspaceId), inScope(userId, scope)),
            )
            .leftJoin(user, eq(user.id, memory.userId))
            .leftJoin(agentTable, and(eq(agentTable.id, memory.agentId), agentVisibleTo(userId)))
            .leftJoin(task, eq(task.id, agentTable.taskId)),
      ),
    }),
  {
    scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
    reads: [
      memorySync,
      memoryRecallSync,
      userSync,
      agentSync,
      taskSync,
      githubPersonalTokenSync,
      githubRepositoryReadSync,
      managerEveryoneSync,
      managerMemberSync,
    ],
    topics: ({ userId, workspaceId }) => [
      [TOPIC.MEMORY, workspaceId],
      [TOPIC.ACCOUNT, userId],
    ],
    serves: (now) => ({ recalledSince: String(now - Duration.toMillis(RECALL_WINDOW)) }),
    input: ({ workspaceId, managerId }) => ({
      workspaceId,
      scope: managerId === "" ? WORKSPACE_MEMORIES : { kind: MEMORY_SCOPE.MANAGER, managerId },
    }),
    answer: ({ memories }) => memories.map(memorySummaryOf),
  },
);

export const workspaceMemoriesRead = workspaceMemoriesServed.live;
