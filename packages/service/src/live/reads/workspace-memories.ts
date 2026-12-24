import { queryBuilder } from "@repo/database/core/query";
import {
  agentVisibleTo,
  managingRole,
  workspaceReachableBy,
} from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { member, user } from "@repo/database/schemas/auth";
import { memory, memoryRecall } from "@repo/database/schemas/memory";
import { task } from "@repo/database/schemas/task";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
  memoryRecallSync,
  memorySync,
  taskSync,
  userSync,
} from "@repo/database/sync/tables";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { WORKSPACE_MEMORIES_READ } from "@repo/features/memory-live";
import { MEMORY_RECALL_WINDOW_DAYS } from "@repo/features/memory-wire";
import { and, eq, exists, gte, isNull, or, sql } from "drizzle-orm";
import { Clock, Duration, Effect } from "effect";
import { instantParam } from "../../sync/live-param.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { admitWorkspaceMember } from "./workspace-member.js";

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

export const workspaceMemoriesRead = bindLiveRead(WORKSPACE_MEMORIES_READ, {
  reads: [
    memorySync,
    memoryRecallSync,
    memberSync,
    userSync,
    agentSync,
    taskSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
    managerMemberSync,
  ],
  topics: ({ userId, workspaceId }) => [
    [TOPIC.MEMORY, workspaceId],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, workspaceId, managerId, recalledSince }) => ({
    memories: liveRowsStatement(
      WORKSPACE_MEMORIES_READ.parts.memories,
      {
        ordered: false,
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
        queryBuilder
          .select(selection)
          .from(memory)
          .leftJoin(user, eq(user.id, memory.userId))
          .leftJoin(agentTable, and(eq(agentTable.id, memory.agentId), agentVisibleTo(userId)))
          .leftJoin(task, eq(task.id, agentTable.taskId))
          .where(
            and(
              eq(memory.organizationId, workspaceId),
              managerId === ""
                ? isNull(memory.managerId)
                : and(
                    eq(memory.managerId, managerId),
                    exists(
                      queryBuilder
                        .select({ id: agentTable.id })
                        .from(agentTable)
                        .where(and(eq(agentTable.id, managerId), agentVisibleTo(userId))),
                    ),
                  ),
              workspaceReachableBy(userId, workspaceId),
            ),
          ),
    ),
  }),
  serve: () =>
    Effect.map(Clock.currentTimeMillis, (now) => ({
      recalledSince: String(now - Duration.toMillis(RECALL_WINDOW)),
    })),
  admit: admitWorkspaceMember,
});
