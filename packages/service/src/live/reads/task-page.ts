import { queryBuilder } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import { SETTLED_PAGE_SIZE, TASK_PAGE_READ } from "@repo/features/task-list-live";
import { TASK_SETTLED } from "@repo/features/task-wire";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { subjectDelta, subjectStatements, type TaskSubject } from "./task-list-moves.js";
import { TASK_LIST_READS } from "./task-list-statements.js";

const FINISHED_AT = sql<number>`floor(extract(epoch from (coalesce(${task.completedAt}, ${task.updatedAt}) at time zone 'UTC')) * 1000)::float8`;

interface SettledPageParams {
  readonly userId: string;
  readonly workspaceId: string;
  readonly beforeAt: string;
  readonly beforeId: string;
}

function settledOf({ workspaceId, beforeAt, beforeId }: SettledPageParams, reached: SQL): SQL {
  const at = Number(beforeAt);

  const past =
    beforeId === "" || beforeAt === "" || !Number.isFinite(at)
      ? sql`true`
      : sql`(${FINISHED_AT}, ${task.id}) < (${at}::float8, ${beforeId}::uuid)`;

  return (
    and(
      reached,
      eq(task.organizationId, workspaceId),
      inArray(task.status, [...TASK_SETTLED]),
      past,
    ) ?? sql`false`
  );
}

function settledSubject(params: SettledPageParams, reached: SQL): TaskSubject {
  const page = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(settledOf(params, reached))
    .orderBy(sql`${FINISHED_AT} desc`, sql`${task.id} desc`)
    .limit(SETTLED_PAGE_SIZE);

  return { tasks: sql`${task.id} in (${page})`, agents: sql`${agentTable.taskId} in (${page})` };
}

function settledPast(params: SettledPageParams, reached: SQL): TaskSubject {
  const settled = queryBuilder.select({ id: task.id }).from(task).where(settledOf(params, reached));

  return { tasks: settledOf(params, reached), agents: sql`${agentTable.taskId} in (${settled})` };
}

export const taskPageRead = bindLiveRead(TASK_PAGE_READ, {
  scope: { of: LIVE_SCOPE.TASKS },
  reads: TASK_LIST_READS,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: (params, reached) =>
    subjectStatements(params.userId, reached, settledSubject(params, reached)),
  delta: subjectDelta(settledPast),
});
