import { queryBuilder } from "@repo/database/core/query";
import { agentWorksFor } from "@repo/database/models/origins";
import { agentVisibleTo } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import {
  PERSON_PAGE_AGENTS,
  PERSON_PAGE_READ,
  PERSON_PAGE_TASKS,
} from "@repo/features/task-list-live";
import { and, desc, eq, or, type SQL, sql } from "drizzle-orm";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { bindLiveRead, liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import {
  movedInWorkspace,
  subjectDelta,
  subjectStatements,
  type TaskSubject,
} from "./task-list-moves.js";
import { TASK_LIST_READS } from "./task-list-statements.js";

function assignedTo(personId: string): SQL {
  return sql`${task.assigneeId} = ${personId}`;
}

function createdOnlyBy(personId: string): SQL {
  return sql`(${task.userId} = ${personId} and ${task.assigneeId} is distinct from ${personId})`;
}

function agentOfPerson(userId: string, reached: SQL, workspaceId: string, personId: string): SQL {
  const reachedTasks = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(reached, eq(task.organizationId, workspaceId)));

  return sql`(${agentWorksFor(personId, userId)} and ${agentVisibleTo(userId)} and ${agentTable.archivedAt} is null and ${agentTable.taskId} in (${reachedTasks}))`;
}

function personTasks(reached: SQL, workspaceId: string, which: SQL) {
  return queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(reached, eq(task.organizationId, workspaceId), which))
    .orderBy(desc(task.updatedAt), desc(task.id))
    .limit(PERSON_PAGE_TASKS);
}

function personAgentTasks(userId: string, reached: SQL, workspaceId: string, personId: string) {
  return queryBuilder
    .select({ id: agentTable.taskId })
    .from(agentTable)
    .where(agentOfPerson(userId, reached, workspaceId, personId))
    .orderBy(desc(agentTable.createdAt), desc(agentTable.id))
    .limit(PERSON_PAGE_AGENTS);
}

interface PersonPageParams {
  readonly userId: string;
  readonly workspaceId: string;
  readonly personId: string;
}

function personSubject(
  { userId, workspaceId, personId }: PersonPageParams,
  reached: SQL,
): TaskSubject {
  const page = sql`(${personTasks(reached, workspaceId, assignedTo(personId))}) union (${personTasks(reached, workspaceId, createdOnlyBy(personId))}) union (${personAgentTasks(userId, reached, workspaceId, personId)})`;

  return { tasks: sql`${task.id} in (${page})`, agents: sql`${agentTable.taskId} in (${page})` };
}

function personPast(
  { userId, workspaceId, personId }: PersonPageParams,
  reached: SQL,
): TaskSubject {
  const ofAgents = queryBuilder
    .select({ id: agentTable.taskId })
    .from(agentTable)
    .where(agentOfPerson(userId, reached, workspaceId, personId));

  const theirs =
    and(
      reached,
      eq(task.organizationId, workspaceId),
      or(assignedTo(personId), createdOnlyBy(personId), sql`${task.id} in (${ofAgents})`),
    ) ?? sql`false`;

  const ofTheirs = queryBuilder.select({ id: task.id }).from(task).where(theirs);

  return { tasks: theirs, agents: sql`${agentTable.taskId} in (${ofTheirs})` };
}

function personCounts(
  { userId, workspaceId, personId }: PersonPageParams,
  reached: SQL,
  narrowed?: SQL,
) {
  const theirs = (which: SQL) =>
    sql<number>`(select count(*)::int from ${task} where ${reached} and ${task.organizationId} = ${workspaceId} and ${which})`;

  return liveRowsStatement(
    PERSON_PAGE_READ.parts.counts,
    {
      columns: {
        personId: sql<string>`${personId}::text`,
        assigned: theirs(assignedTo(personId)),
        created: theirs(createdOnlyBy(personId)),
        agents: sql<number>`(select count(*)::int from ${agentTable} where ${agentOfPerson(userId, reached, workspaceId, personId)})`,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(sql`(select 1) as "one"`)
        .where(narrowed ?? sql`true`),
  );
}

const personDelta = subjectDelta(personPast);

export const personPageRead = bindLiveRead(PERSON_PAGE_READ, {
  scope: { of: LIVE_SCOPE.TASKS },
  reads: TASK_LIST_READS,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: (params, reached) => ({
    counts: personCounts(params, reached),
    ...subjectStatements(params.userId, reached, personSubject(params, reached)),
  }),
  delta: {
    ...personDelta,
    statements: (params, moved, reached) => ({
      counts: personCounts(params, reached, movedInWorkspace(params.workspaceId, moved)),
      ...personDelta.statements(params, moved, reached),
    }),
  },
});
