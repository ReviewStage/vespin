import { queryBuilder } from "@repo/database/core/query";
import { taskReachableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import { SETTLED_PAGE_SIZE, TASK_PAGE_READ } from "@repo/features/task-list-live";
import { TASK_SETTLED } from "@repo/features/task-wire";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { bindLiveRead } from "../live-read-binding.js";
import { subjectDelta, subjectStatements, type TaskSubject } from "./task-list-moves.js";
import { TASK_LIST_TABLES } from "./task-list-statements.js";

const FINISHED_AT = sql<number>`floor(extract(epoch from (coalesce(${task.completedAt}, ${task.updatedAt}) at time zone 'UTC')) * 1000)::float8`;

interface SettledPageParams {
  readonly userId: string;
  readonly workspaceId: string;
  readonly beforeAt: string;
  readonly beforeId: string;
}

function settledOf({ userId, workspaceId, beforeAt, beforeId }: SettledPageParams): SQL {
  const at = Number(beforeAt);

  const past =
    beforeId === "" || beforeAt === "" || !Number.isFinite(at)
      ? sql`true`
      : sql`(${FINISHED_AT}, ${task.id}) < (${at}::float8, ${beforeId}::uuid)`;

  return (
    and(
      taskReachableBy(userId),
      eq(task.organizationId, workspaceId),
      inArray(task.status, [...TASK_SETTLED]),
      past,
    ) ?? sql`false`
  );
}

function settledSubject(params: SettledPageParams): TaskSubject {
  const page = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(settledOf(params))
    .orderBy(sql`${FINISHED_AT} desc`, sql`${task.id} desc`)
    .limit(SETTLED_PAGE_SIZE);

  return { tasks: sql`${task.id} in (${page})`, agents: sql`${agentTable.taskId} in (${page})` };
}

function settledPast(params: SettledPageParams): TaskSubject {
  const settled = queryBuilder.select({ id: task.id }).from(task).where(settledOf(params));

  return { tasks: settledOf(params), agents: sql`${agentTable.taskId} in (${settled})` };
}

export const taskPageRead = bindLiveRead(TASK_PAGE_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: (params) => subjectStatements(params.userId, settledSubject(params)),
  delta: subjectDelta(settledPast),
});
