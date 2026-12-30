import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { memberQueries } from "@repo/database/core/scoped-db";
import {
  agentReadableBy,
  agentVisibleTo,
  taskReadableBy,
} from "@repo/database/models/workspace-store";
import {
  agentPin,
  agentPullRequest,
  agentRead,
  device,
  taskFollower,
  taskPin,
  taskRead,
} from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { automationRun } from "@repo/database/schemas/automation";
import { task } from "@repo/database/schemas/task";
import { taskBlock } from "@repo/database/schemas/task-block";
import { workspaceSandboxSize } from "@repo/database/schemas/workspace-sandbox-size";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentApprovalSync,
  agentBootSync,
  agentMilestoneSync,
  agentPinSync,
  agentPullRequestSync,
  agentReadSync,
  agentSandboxSync,
  agentSync,
  automationRunSync,
  conversationsSync,
  deviceSync,
  messagesSync,
  originLinkSync,
  taskBlockSync,
  taskFollowerSync,
  taskPinSync,
  taskReadSync,
  taskSync,
  turnsSync,
  userSync,
  workspaceSandboxSizeSync,
} from "@repo/database/sync/tables";
import { and, or, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";
import { agentsStatement, tasksStatement } from "./task-list-statements.js";

export function movedPlans(moved: SyncMoved): SQL {
  const tasks = moved.keys(taskSync, task.id);
  const members = moved.keys(userSync, user.id);

  const blockedByMoved = sql`(${queryBuilder
    .select({ id: taskBlock.blockedTaskId })
    .from(taskBlock)
    .where(liveKeysIn(taskBlock.blockerTaskId, tasks))})`;

  const ofPinnedAgent = sql`(${queryBuilder
    .select({ taskId: agentTable.taskId })
    .from(agentTable)
    .where(liveKeysIn(agentTable.id, moved.keys(agentPinSync, agentPin.agentId)))})`;

  return (
    or(
      liveKeysIn(task.id, [
        ...tasks,
        ...moved.keys(taskPinSync, taskPin.taskId),
        ...moved.keys(taskReadSync, taskRead.taskId),
        ...moved.keys(taskBlockSync, taskBlock.blockedTaskId),
        ...moved.keys(taskBlockSync, taskBlock.blockerTaskId),
        ...moved.keys(taskFollowerSync, taskFollower.taskId),
        ...moved.topics(taskSync, TOPIC.TASK_PARENT),
      ]),
      sql`${task.id} in ${blockedByMoved}`,
      sql`${task.id} in ${ofPinnedAgent}`,
      liveKeysIn(task.userId, members),
      liveKeysIn(task.assigneeId, members),
      liveKeysIn(task.managerAgentId, moved.keys(agentSync, agentTable.id)),
    ) ?? sql`false`
  );
}

function waysAgentsMoved(moved: SyncMoved): readonly SQL[] {
  const agents = moved.keys(agentSync, agentTable.id);
  const members = moved.keys(userSync, user.id);

  const ofPinnedAgent = sql`(${queryBuilder
    .select({ taskId: agentTable.taskId })
    .from(agentTable)
    .where(liveKeysIn(agentTable.id, moved.keys(agentPinSync, agentPin.agentId)))})`;

  return [
    liveKeysIn(agentTable.id, [
      ...agents,
      ...moved.keys(agentPinSync, agentPin.agentId),
      ...moved.keys(agentReadSync, agentRead.agentId),
      ...moved.keys(agentPullRequestSync, agentPullRequest.agentId),
      ...moved.topics(agentMilestoneSync, TOPIC.AGENT),
      ...moved.topics(agentApprovalSync, TOPIC.AGENT),
      ...moved.topics(originLinkSync, TOPIC.AGENT),
      ...moved.topics(agentSandboxSync, TOPIC.AGENT),
      ...moved.topics(agentBootSync, TOPIC.AGENT),
      ...moved.topics(turnsSync, TOPIC.AGENT),
    ]),
    liveKeysIn(agentTable.conversationId, [
      ...moved.topics(messagesSync, TOPIC.CONVERSATION),
      ...moved.topics(conversationsSync, TOPIC.CONVERSATION),
    ]),
    liveKeysIn(agentTable.taskId, [
      ...moved.keys(taskSync, task.id),
      ...moved.keys(taskPinSync, taskPin.taskId),
    ]),
    sql`${agentTable.taskId} in ${ofPinnedAgent}`,
    liveKeysIn(agentTable.userId, members),
    liveKeysIn(sql`${agentTable.archivedBy} ->> 'userId'`, members),
    liveKeysIn(agentTable.deviceId, moved.keys(deviceSync, device.id)),
    liveKeysIn(agentTable.automationRunId, moved.keys(automationRunSync, automationRun.id)),
    liveKeysIn(
      agentTable.organizationId,
      moved.keys(workspaceSandboxSizeSync, workspaceSandboxSize.organizationId),
    ),
  ];
}

function agentsFoundBy(ways: readonly SQL[]): SQL {
  const found = ways.map((way) =>
    queryBuilder.select({ id: agentTable.id }).from(agentTable).where(way).getSQL(),
  );

  return sql`${agentTable.id} = any(array(${sql.join(found, sql` union all `)}))`;
}

export function movedAgents(moved: SyncMoved): SQL {
  return agentsFoundBy(waysAgentsMoved(moved));
}

export function withheldTasks(userId: string, moved: SyncMoved) {
  const named = [...moved.keys(taskSync, task.id), ...moved.keys(taskPinSync, taskPin.taskId)];

  return liveStatementOf(
    queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(and(liveKeysIn(task.id, named), sql`${taskReadableBy(userId)} is not true`)),
  );
}

export function withheldAgents(userId: string, moved: SyncMoved) {
  const named = [
    ...moved.keys(agentSync, agentTable.id),
    ...moved.keys(agentPinSync, agentPin.agentId),
  ];

  return liveStatementOf(
    queryBuilder
      .select({ id: agentTable.id })
      .from(agentTable)
      .where(and(liveKeysIn(agentTable.id, named), sql`${agentReadableBy(userId)} is not true`)),
  );
}

export interface TaskSubject {
  readonly tasks: SQL;
  readonly agents: SQL;
}

export function subjectStatements(userId: string, subject: TaskSubject) {
  const db = memberQueries(userId);

  return {
    tasks: tasksStatement(db, userId, subject.tasks),
    agents: agentsStatement(db, userId, subject.agents),
  };
}

function touchedTasks(moved: SyncMoved): readonly string[] {
  return [
    ...moved.topics(agentSync, TOPIC.TASK),
    ...moved.topics(originLinkSync, TOPIC.TASK),
    ...moved.topics(taskBlockSync, TOPIC.TASK),
    ...moved.topics(taskSync, TOPIC.TASK_PARENT),
  ];
}

function unseenSubject(userId: string, reached: SQL, moved: SyncMoved) {
  const tasks = [
    ...moved.keys(taskSync, task.id),
    ...moved.keys(taskPinSync, taskPin.taskId),
    ...touchedTasks(moved),
  ];

  const agents = [
    ...moved.keys(agentSync, agentTable.id),
    ...moved.keys(agentPinSync, agentPin.agentId),
  ];

  return {
    tasks: liveStatementOf(
      queryBuilder
        .select({ id: task.id })
        .from(task)
        .where(and(liveKeysIn(task.id, tasks), sql`${reached} is not true`)),
    ),
    agents: liveStatementOf(
      queryBuilder
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(liveKeysIn(agentTable.id, agents), sql`${agentVisibleTo(userId)} is not true`)),
    ),
  };
}

function movedSubject(subject: TaskSubject, moved: SyncMoved): TaskSubject {
  const touched = touchedTasks(moved);

  return {
    tasks: and(subject.tasks, or(movedPlans(moved), liveKeysIn(task.id, touched))) ?? sql`false`,
    agents:
      and(
        subject.agents,
        agentsFoundBy([...waysAgentsMoved(moved), liveKeysIn(agentTable.taskId, touched)]),
      ) ?? sql`false`,
  };
}

export function subjectDelta<Params extends { readonly userId: string }>(
  movingOf: (params: Params, reached: SQL) => TaskSubject,
) {
  return {
    anyTopic: [messagesSync, conversationsSync],
    own: {
      tasks: [
        taskSync,
        { table: taskPinSync, column: taskPin.taskId },
        { table: agentSync, topic: TOPIC.TASK },
        { table: taskBlockSync, topic: TOPIC.TASK },
        { table: taskSync, topic: TOPIC.TASK_PARENT },
      ],
      agents: [agentSync, { table: agentPinSync, column: agentPin.agentId }],
    },
    withheld: ({ userId }: Params, moved: SyncMoved, reached: SQL) =>
      unseenSubject(userId, reached, moved),
    statements: (params: Params, moved: SyncMoved, reached: SQL) =>
      subjectStatements(params.userId, movedSubject(movingOf(params, reached), moved)),
  };
}

export function movedInWorkspace(workspaceId: string, moved: SyncMoved): SQL {
  const moving = [taskSync, agentSync, originLinkSync].some((table) =>
    moved.topics(table, TOPIC.WORKSPACE).includes(workspaceId),
  );

  return moving ? sql`true` : sql`false`;
}
