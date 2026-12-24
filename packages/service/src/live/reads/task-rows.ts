import { queryBuilder } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import { taskBlock } from "@repo/database/schemas/task-block";
import { TASK_RELATIONS_READ, TASK_ROWS_READ } from "@repo/features/task-list-live";
import { eq, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { bindLiveRead } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { subjectDelta, subjectStatements, type TaskSubject } from "./task-list-moves.js";
import { TASK_LIST_READS } from "./task-list-statements.js";

function taskNamedBy(id: string): SQL {
  const ofAgent = queryBuilder
    .select({ taskId: agentTable.taskId })
    .from(agentTable)
    .where(eq(agentTable.id, id));

  return or(eq(task.id, id), sql`${task.id} in (${ofAgent})`) ?? sql`false`;
}

function namedSubject({ id }: { readonly userId: string; readonly id: string }): TaskSubject {
  const ofTask = queryBuilder.select({ id: task.id }).from(task).where(taskNamedBy(id));

  return {
    tasks: taskNamedBy(id),
    agents: or(eq(agentTable.id, id), sql`${agentTable.taskId} in (${ofTask})`) ?? sql`false`,
  };
}

export const taskRowsRead = bindLiveRead(TASK_ROWS_READ, {
  scope: { of: LIVE_SCOPE.TASKS },
  reads: TASK_LIST_READS,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: (params, reached) => subjectStatements(params.userId, reached, namedSubject(params)),
  delta: subjectDelta(namedSubject),
});

const relatedFrom = alias(task, "related_from");

function taskRelatedTo(id: string): SQL {
  const parent = queryBuilder
    .select({ id: relatedFrom.parentTaskId })
    .from(relatedFrom)
    .where(eq(relatedFrom.id, id));

  const blockers = queryBuilder
    .select({ id: taskBlock.blockerTaskId })
    .from(taskBlock)
    .where(eq(taskBlock.blockedTaskId, id));

  const blocked = queryBuilder
    .select({ id: taskBlock.blockedTaskId })
    .from(taskBlock)
    .where(eq(taskBlock.blockerTaskId, id));

  return (
    or(
      eq(task.parentTaskId, id),
      sql`${task.id} in (${parent})`,
      sql`${task.id} in (${blockers})`,
      sql`${task.id} in (${blocked})`,
    ) ?? sql`false`
  );
}

function relatedSubject({ id }: { readonly userId: string; readonly id: string }): TaskSubject {
  const related = queryBuilder.select({ id: task.id }).from(task).where(taskRelatedTo(id));

  return { tasks: taskRelatedTo(id), agents: sql`${agentTable.taskId} in (${related})` };
}

export const taskRelationsRead = bindLiveRead(TASK_RELATIONS_READ, {
  scope: { of: LIVE_SCOPE.TASKS },
  reads: TASK_LIST_READS,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: (params, reached) =>
    subjectStatements(params.userId, reached, relatedSubject(params)),
  delta: subjectDelta(relatedSubject),
});
