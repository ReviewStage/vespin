import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { milestonesOfAgent } from "@repo/database/models/agent-milestones";
import { sandboxRecordedFor } from "@repo/database/models/agent-sandboxes";
import {
  AGENT_BRIEF_OF_ROW,
  AGENT_RUN_AUTOMATION,
  PULL_REQUEST_ARRAY_OF_AGENT,
  PULL_REQUEST_OF_AGENT_BRANCH,
} from "@repo/database/models/agent-store";
import { fromMessageReachedBy } from "@repo/database/models/from-message";
import { HANDED_SWITCH_KEY } from "@repo/database/models/handed-switch";
import { agentWorksFor, agentWorksForSeenBy } from "@repo/database/models/origins";
import { taskMadeByRun } from "@repo/database/models/run-tasks";
import { taskBlockedFor, taskBlockIdsFor } from "@repo/database/models/task-block-store";
import {
  agentReachableBy,
  agentReadableBy,
  agentVisibleTo,
  MANAGER_IS_PRIVATE,
  taskReachableBy,
  taskReadableBy,
  workspacesWithTasks,
} from "@repo/database/models/workspace-store";
import {
  agentPin,
  agentPullRequest,
  agentRead,
  conversations,
  device,
  taskFollower,
  taskPin,
  taskRead,
} from "@repo/database/schemas";
import { agentTable } from "@repo/database/schemas/agent";
import { agentApproval } from "@repo/database/schemas/agent-approval";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { AGENT_SANDBOX_STATE, agentSandboxTable } from "@repo/database/schemas/agent-sandbox";
import { member, user } from "@repo/database/schemas/auth";
import { automationRun } from "@repo/database/schemas/automation";
import { inboxItem } from "@repo/database/schemas/inbox";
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
  automationSync,
  conversationsSync,
  deviceSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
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
import { BOOT_PHASE, type WireBootPhase } from "@repo/features/agent-boot";
import { SANDBOX_STATE, type SandboxState } from "@repo/features/agent-sandbox-wire";
import { type AgentFailure, CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { ORDER } from "@repo/features/live-read";
import {
  NO_TASK_OWNER,
  PERSON_PAGE_AGENTS,
  PERSON_PAGE_READ,
  PERSON_PAGE_TASKS,
  SETTLED_PAGE_SIZE,
  TASK_LIST_READ,
  TASK_LIVE_WINDOW_MILLIS,
  TASK_PAGE_READ,
  TASK_RELATIONS_READ,
  TASK_ROWS_READ,
  TASK_SEARCH_LIMIT,
  TASK_SEARCH_READ,
} from "@repo/features/task-list-live";
import { TASK_BLOCK_RELATION, TASK_SETTLED } from "@repo/features/task-wire";
import { typedTaskKeyOf } from "@repo/features/workspace-key";
import { SANDBOX_LEASE_TTL } from "@repo/sandbox";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Clock, Duration, Effect } from "effect";
import { failureWordOf } from "../../agents/coder-host/status.js";
import { UNCHOSEN_SANDBOX_VCPUS } from "../../agents/sandbox-home.js";
import { hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { instantParam } from "../../sync/live-param.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import {
  lastSettledAtIn,
  latestTurnOf,
  readerMessagedAtIn,
  sessionEndedOf,
} from "../agent-standing.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { lostReach, TASK_ADMISSION_TABLES } from "./task-reach.js";

type AgentRow = (typeof TASK_LIST_READ.parts.agents.row)["Encoded"];

const starter = alias(user, "starter");
const archiver = alias(user, "archiver");
const assignee = alias(user, "assignee");
const manager = alias(agentTable, "manager");
const subTask = alias(task, "sub_task");

function subTaskCountOf(userId: string, finished: boolean): SQL<number> {
  const reached = queryBuilder.select({ id: task.id }).from(task).where(taskReachableBy(userId));

  const children = queryBuilder
    .select({ count: sql<number>`count(*)::int` })
    .from(subTask)
    .where(
      and(
        eq(subTask.parentTaskId, task.id),
        inArray(subTask.id, reached),
        finished ? inArray(subTask.status, [...TASK_SETTLED]) : undefined,
      ),
    );

  return sql<number>`(${children})`;
}

function followersColumnOf<Value>(
  column: typeof taskFollower.userId | typeof taskFollower.machines,
) {
  const followers = queryBuilder
    .select({ value: column })
    .from(taskFollower)
    .where(
      and(
        eq(taskFollower.taskId, task.id),
        exists(
          queryBuilder
            .select({ one: sql`1` })
            .from(member)
            .where(
              and(
                eq(member.userId, taskFollower.userId),
                eq(member.organizationId, task.organizationId),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(taskFollower.createdAt), asc(taskFollower.userId));

  return sql<Value[] | null>`array(${followers})`;
}

function tasksStatement(userId: string, narrowed: SQL = sql`true`) {
  return liveRowsStatement(
    TASK_LIST_READ.parts.tasks,
    {
      ordered: false,
      columns: {
        id: task.id,
        archivedAt: sql<null>`null::bigint`,
        workspaceId: task.organizationId,
        name: task.name,
        repository: task.repository,
        ownerId: sql<string>`coalesce(${task.userId}, ${NO_TASK_OWNER})`,
        ownerName: outerJoined(user.name),
        assigneeId: task.assigneeId,
        assigneeName: outerJoined(assignee.name),
        managerAgentId: outerJoined(manager.id),
        managerName: sql<string | null>`coalesce(${manager.title}, ${manager.model})`,
        managerFace: outerJoined(manager.face),
        pinPosition: taskPin.position,
        status: task.status,
        priority: task.priority,
        number: task.number,
        creatorActor: task.creatorActor,
        creatorAgentId: task.creatorAgentId,
        fromMessage: fromMessageReachedBy(userId, task.fromMessage),
        parentTaskId: task.parentTaskId,
        subTaskCount: subTaskCountOf(userId, false),
        finishedSubTaskCount: subTaskCountOf(userId, true),
        mode: task.mode,
        blocked: sql<boolean>`${taskBlockedFor(userId)}`,
        blockedBy: taskBlockIdsFor(userId, TASK_BLOCK_RELATION.BLOCKED_BY),
        blocks: taskBlockIdsFor(userId, TASK_BLOCK_RELATION.BLOCKS),
        madeByRun: sql<boolean>`${taskMadeByRun(task.id)}`,
        markedUnread: sql<boolean>`coalesce(${taskRead.markedUnread}, false)`,
        followerIds: followersColumnOf<string>(taskFollower.userId),
        followerMachines: followersColumnOf<boolean>(taskFollower.machines),
      },
      instants: {
        pinnedAt: outerJoined(taskPin.pinnedAt),
        readThrough: sql<Date>`coalesce(${taskRead.readThrough}, ${task.readThrough}, ${task.createdAt})`,
        completedAt: task.completedAt,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(task)
        .leftJoin(taskPin, and(eq(taskPin.taskId, task.id), eq(taskPin.userId, userId)))
        .leftJoin(taskRead, and(eq(taskRead.taskId, task.id), eq(taskRead.userId, userId)))
        .leftJoin(user, eq(user.id, task.userId))
        .leftJoin(assignee, eq(assignee.id, task.assigneeId))
        .leftJoin(
          manager,
          and(eq(manager.id, task.managerAgentId), agentReachableBy(userId, manager)),
        )
        .where(and(taskReachableBy(userId), narrowed)),
  );
}

function pinnedTaskOf(userId: string): SQL {
  const pinnedAgentTasks = queryBuilder
    .select({ taskId: agentTable.taskId })
    .from(agentPin)
    .innerJoin(agentTable, eq(agentTable.id, agentPin.agentId))
    .where(eq(agentPin.userId, userId));

  return (
    or(
      exists(
        queryBuilder
          .select({ one: sql`1` })
          .from(taskPin)
          .where(and(eq(taskPin.taskId, task.id), eq(taskPin.userId, userId))),
      ),
      sql`${task.id} in (${pinnedAgentTasks})`,
    ) ?? sql`false`
  );
}

function liveTaskOf(userId: string, since: Date): SQL {
  return (
    or(
      pinnedTaskOf(userId),
      notInArray(task.status, [...TASK_SETTLED]),
      gte(task.updatedAt, since),
    ) ?? sql`true`
  );
}

function liveAgentOf(userId: string, since: Date): SQL {
  return exists(
    queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(
        and(eq(task.id, agentTable.taskId), taskReachableBy(userId), liveTaskOf(userId, since)),
      ),
  );
}

function listedAgentOf(userId: string, since: Date): SQL {
  const onNoTask = and(
    isNull(agentTable.taskId),
    or(isNull(agentTable.archivedAt), gte(agentTable.archivedAt, since)),
  );

  return or(liveAgentOf(userId, since), onNoTask) ?? sql`false`;
}

function issuesStatement() {
  return liveRowsStatement(
    TASK_LIST_READ.parts.issues,
    { ordered: false, columns: { id: task.id } },
    (selection) => queryBuilder.select(selection).from(task).where(sql`false`),
  );
}

const PENDING_CHOICE = sql`(${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text -> 'choice')`;

function agentsStatement(userId: string, narrowed: SQL = sql`true`) {
  const latest = latestTurnOf(agentTable.conversationId, "latest_turn");

  return liveRowsStatement(
    TASK_LIST_READ.parts.agents,
    {
      ordered: false,
      columns: {
        id: agentTable.id,
        taskId: agentTable.taskId,
        workspaceId: agentTable.organizationId,
        model: sql<string>`coalesce(${PENDING_CHOICE} ->> 'model', ${agentTable.model})`,
        effort: sql<string>`coalesce(${PENDING_CHOICE} ->> 'effort', ${agentTable.effort})`,
        contextWindow: sql<
          string | null
        >`case when ${PENDING_CHOICE} is null then ${agentTable.contextWindow} else coalesce(${PENDING_CHOICE} ->> 'contextWindow', ${CONTEXT_WINDOW.LONG}) end`,
        title: agentTable.title,
        kind: agentTable.kind,
        face: agentTable.face,
        managerRole: agentTable.managerRole,
        isPrivate: MANAGER_IS_PRIVATE,
        brief: AGENT_BRIEF_OF_ROW,
        repository: agentTable.repository,
        sandboxVcpus: SANDBOX_VCPUS_OF_AGENT,
        starterId: agentTable.userId,
        starterName: outerJoined(starter.name),
        worksFor: agentWorksForSeenBy(userId),
        startedByAgentId: agentTable.startedByAgentId,
        automationId: agentTable.automationId,
        automationName: sql<string | null>`${agentTable.automationOrigin} ->> 'name'`,
        runId: agentTable.automationRunId,
        runAutomationId: AGENT_RUN_AUTOMATION,
        archivedBy: agentTable.archivedBy,
        archiverName: outerJoined(archiver.name),
        disabledServers: agentTable.disabledServers,
        published: PULL_REQUEST_OF_AGENT_BRANCH,
        pullRequests: PULL_REQUEST_ARRAY_OF_AGENT,
        milestones: milestonesOfAgent<AgentRow["milestones"]>(),
        startedFrom: agentTable.startedFrom,
        source: agentTable.source,
        fromMessage: fromMessageReachedBy(userId, agentTable.fromMessage),
        runtime: sql<
          typeof conversations.runtime._.data | null
        >`coalesce(${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text ->> 'to', ${conversations.runtime})`,
        machine: sql<string | null>`${agentTable.machine}`,
        deviceId: agentTable.deviceId,
        deviceName: outerJoined(device.name),
        pinPosition: agentPin.position,
        turnId: outerJoined(latest.id),
        turnStatus: outerJoined(latest.status),
        cancelRequested: sql<boolean | null>`${isNotNull(latest.cancelRequestedAt)}`,
        turnFailure: sql<AgentFailure | null>`case when ${latest.id} is null then null else ${failureWordOf(latest)} end`,
        turnSessionEnded: sessionEndedOf(latest),
        waitsOnCap: sql<boolean | null>`${latest.waitsOnCap}`,
        waitsOnDevice: sql<boolean | null>`${latest.waitsOnDevice}`,
        sandboxOpen: sql<boolean>`${conversations.runtimeSessionId} is not null`,
        permissionMode: agentTable.permissionMode,
        pendingApprovals: PENDING_APPROVALS_OF_AGENT,
        sandboxState: SANDBOX_STATE_OF_AGENT,
        bootPhase: sql<WireBootPhase | null>`case when ${agentBootTable.phase} = ${BOOT_PHASE.BUILDING} then ${BOOT_PHASE.STARTING} else ${agentBootTable.phase} end`,
        sandboxRunsUntil: SANDBOX_RUNS_UNTIL_OF_AGENT,
        markedUnread: sql<boolean>`coalesce(${agentRead.markedUnread}, false)`,
        notice: sql<
          AgentRow["notice"]
        >`case when ${agentTable.notice} ->> 'to' = ${userId} then ${agentTable.notice} end`,
      },
      instants: {
        archivedAt: agentTable.archivedAt,
        pinnedAt: outerJoined(agentPin.pinnedAt),
        readThrough: sql<Date>`coalesce(${agentRead.readThrough}, ${agentTable.createdAt})`,
        saidAt: agentTable.saidAt,
        messagedAt: readerMessagedAtIn(agentTable.conversationId, userId),
        createdAt: agentTable.createdAt,
        cancelRequestedAt: latest.cancelRequestedAt,
        queuedAt: outerJoined(latest.queuedAt),
        startedAt: latest.startedAt,
        settledAt: latest.settledAt,
        leaseUntil: latest.leaseUntil,
        waitsUntil: latest.waitsUntil,
        awaitingLineAt: sql<Date | null>`null::timestamptz`,
        lastSettledAt: lastSettledAtIn(agentTable.conversationId),
        sandboxStateAt: SANDBOX_STATE_AT_OF_AGENT,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(agentTable)
        .leftJoin(agentPin, and(eq(agentPin.agentId, agentTable.id), eq(agentPin.userId, userId)))
        .leftJoin(
          agentRead,
          and(eq(agentRead.agentId, agentTable.id), eq(agentRead.userId, userId)),
        )
        .leftJoin(starter, eq(starter.id, agentTable.userId))
        .leftJoin(archiver, eq(archiver.id, sql`${agentTable.archivedBy} ->> 'userId'`))
        .leftJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .leftJoin(
          agentSandboxTable,
          and(
            eq(agentSandboxTable.sandboxName, sandboxRecordedFor(conversations.runtimeSessionId)),
            eq(agentSandboxTable.agentId, agentTable.id),
          ),
        )
        .leftJoin(device, eq(device.id, agentTable.deviceId))
        .leftJoin(agentBootTable, eq(agentBootTable.agentId, agentTable.id))
        .leftJoinLateral(latest, sql`true`)
        .where(and(agentVisibleTo(userId), narrowed)),
  );
}

export function inboxHoldersStatements(userId: string, items: SQL) {
  const held = (column: typeof inboxItem.taskId | typeof inboxItem.agentId) =>
    sql`(select ${column} from ${inboxItem} where ${inboxItem.id} in (${items}))`;

  return {
    tasks: tasksStatement(userId, sql`${task.id} in ${held(inboxItem.taskId)}`),
    agents: agentsStatement(
      userId,
      sql`(${agentTable.taskId} in ${held(inboxItem.taskId)} or ${agentTable.id} in ${held(inboxItem.agentId)})`,
    ),
  };
}

export function inboxOutsideStatements(userId: string, named: SQL, since: Date, carried: boolean) {
  const outside = carried
    ? sql`(${task.id} in (${named}) and not coalesce(${liveTaskOf(userId, since)}, false))`
    : sql`false`;

  const outsideTasks = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(taskReachableBy(userId), outside));

  return {
    outsideTasks: tasksStatement(userId, outside),
    outsideAgents: agentsStatement(
      userId,
      carried ? inArray(agentTable.taskId, outsideTasks) : sql`false`,
    ),
  };
}

const SANDBOX_VCPUS_OF_AGENT = sql<number>`coalesce((select ${workspaceSandboxSize.vcpus} from ${workspaceSandboxSize} where ${workspaceSandboxSize.organizationId} = ${agentTable.organizationId}), ${UNCHOSEN_SANDBOX_VCPUS})`;

const SANDBOX_STATE_OF_AGENT = sql<SandboxState | null>`case
  when ${agentSandboxTable.sandboxName} is null then null
  when ${agentSandboxTable.state} <> ${AGENT_SANDBOX_STATE.LIVE} then ${SANDBOX_STATE.OFF}
  when ${agentSandboxTable.bootingSince} is not null then ${SANDBOX_STATE.BOOTING}
  else ${SANDBOX_STATE.RUNNING} end`;

const SANDBOX_STATE_AT_OF_AGENT = sql<Date | null>`coalesce(${agentSandboxTable.bootingSince}, ${agentSandboxTable.usedAt})`;

const SANDBOX_RUNS_UNTIL_OF_AGENT = sql<number | null>`case
  when ${agentSandboxTable.state} = ${AGENT_SANDBOX_STATE.LIVE} and ${agentSandboxTable.bootingSince} is null
  then floor(extract(epoch from (${agentSandboxTable.usedAt} at time zone 'UTC')) * 1000)::float8 + ${Duration.toMillis(SANDBOX_LEASE_TTL)} end`;

const PENDING_APPROVALS_OF_AGENT = sql<
  AgentRow["pendingApprovals"]
>`array(select ${agentApproval.ask} from ${agentApproval} where ${agentApproval.agentId} = ${agentTable.id} and ${agentApproval.settledAt} is null order by ${agentApproval.createdAt}, ${agentApproval.id})`;

function idAmong(table: typeof task | typeof agentTable, wheres: readonly SQL[]): SQL {
  const ids = wheres.map(
    (where) => sql`(${queryBuilder.select({ id: table.id }).from(table).where(where)})`,
  );

  return sql`${table.id} = any(array(${sql.join(ids, sql` union all `)}))`;
}

function movedPlans(moved: SyncMoved): SQL {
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

  return idAmong(task, [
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
  ]);
}

function movedAgents(moved: SyncMoved): SQL {
  const agents = moved.keys(agentSync, agentTable.id);
  const members = moved.keys(userSync, user.id);

  const ofPinnedAgent = sql`(${queryBuilder
    .select({ taskId: agentTable.taskId })
    .from(agentTable)
    .where(liveKeysIn(agentTable.id, moved.keys(agentPinSync, agentPin.agentId)))})`;

  return idAmong(agentTable, [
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
  ]);
}

const TASKS_A_PAGE = 80;

export const TASK_LIST_TABLES = [
  taskSync,
  taskBlockSync,
  taskFollowerSync,
  taskPinSync,
  taskReadSync,
  agentSync,
  agentPinSync,
  agentReadSync,
  agentPullRequestSync,
  agentMilestoneSync,
  agentApprovalSync,
  originLinkSync,
  agentSandboxSync,
  agentBootSync,
  automationSync,
  automationRunSync,
  userSync,
  turnsSync,
  messagesSync,
  conversationsSync,
  deviceSync,
  memberSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  workspaceSandboxSizeSync,
];

function withheldTasks(userId: string, moved: SyncMoved) {
  const named = [...moved.keys(taskSync, task.id), ...moved.keys(taskPinSync, taskPin.taskId)];

  return liveStatementOf(
    queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(and(liveKeysIn(task.id, named), sql`${taskReadableBy(userId)} is not true`)),
  );
}

function withheldAgents(userId: string, moved: SyncMoved) {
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

interface TaskSubject {
  readonly tasks: SQL;
  readonly agents: SQL;
}

function subjectStatements(userId: string, subject: TaskSubject) {
  return {
    tasks: tasksStatement(userId, subject.tasks),
    agents: agentsStatement(userId, subject.agents),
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

function unseenSubject(userId: string, moved: SyncMoved) {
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
        .where(and(liveKeysIn(task.id, tasks), sql`${taskReachableBy(userId)} is not true`)),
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
      and(subject.agents, or(movedAgents(moved), liveKeysIn(agentTable.taskId, touched))) ??
      sql`false`,
  };
}

function subjectDelta<Params extends { readonly userId: string }>(
  movingOf: (params: Params) => TaskSubject,
) {
  return {
    whole: TASK_ADMISSION_TABLES,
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
    withheld: ({ userId }: Params, moved: SyncMoved) => unseenSubject(userId, moved),
    lost: ({ userId }: Params, moved: SyncMoved) => lostReach(userId, moved),
    statements: (params: Params, moved: SyncMoved) =>
      subjectStatements(params.userId, movedSubject(movingOf(params), moved)),
  };
}

export const tasksRead = bindLiveRead(TASK_LIST_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  serve: () =>
    Effect.map(Clock.currentTimeMillis, (now) => ({
      liveSince: String(now - TASK_LIVE_WINDOW_MILLIS),
    })),
  statements: ({ userId, liveSince }) => {
    const since = instantParam(liveSince);

    return {
      tasks: tasksStatement(userId, liveTaskOf(userId, since)),
      agents: agentsStatement(userId, listedAgentOf(userId, since)),
      issues: issuesStatement(),
    };
  },
  delta: {
    whole: TASK_ADMISSION_TABLES,
    anyTopic: [messagesSync, conversationsSync],
    own: {
      tasks: [taskSync, { table: taskPinSync, column: taskPin.taskId }],
      agents: [agentSync, { table: agentPinSync, column: agentPin.agentId }],
    },
    withheld: ({ userId }, moved) => ({
      tasks: withheldTasks(userId, moved),
      agents: withheldAgents(userId, moved),
    }),
    lost: ({ userId }, moved) => lostReach(userId, moved),
    statements: ({ userId, liveSince }, moved) => {
      const since = instantParam(liveSince);

      return {
        tasks: tasksStatement(
          userId,
          and(liveTaskOf(userId, since), movedPlans(moved)) ?? sql`false`,
        ),
        agents: agentsStatement(
          userId,
          and(listedAgentOf(userId, since), movedAgents(moved)) ?? sql`false`,
        ),
        issues: issuesStatement(),
      };
    },
    page: {
      size: TASKS_A_PAGE,
      order: [
        [task.createdAt, ORDER.DESC],
        [task.id, ORDER.DESC],
      ],
      parents: ({ userId, liveSince }) => ({
        table: task,
        where:
          and(taskReachableBy(userId), liveTaskOf(userId, instantParam(liveSince))) ?? sql`false`,
      }),
      statements: (params, { keys, first }) => {
        const { userId } = params;
        const since = instantParam(params.liveSince);

        const ofPage = or(
          liveKeysIn(agentTable.taskId, keys),
          first ? isNull(agentTable.taskId) : undefined,
        );

        return {
          tasks: tasksStatement(
            userId,
            and(liveTaskOf(userId, since), liveKeysIn(task.id, keys)) ?? sql`false`,
          ),
          agents: agentsStatement(userId, and(listedAgentOf(userId, since), ofPage) ?? sql`false`),
          issues: issuesStatement(),
        };
      },
    },
  },
  beside: ({ params }) =>
    Effect.map(hostedStoreOrUnavailable(workspacesWithTasks(params.userId)), (taskWorkspaces) => ({
      taskWorkspaces,
      liveSince: instantParam(params.liveSince).getTime(),
    })),
});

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
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: (params) => subjectStatements(params.userId, namedSubject(params)),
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
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: (params) => subjectStatements(params.userId, relatedSubject(params)),
  delta: subjectDelta(relatedSubject),
});

function containing(word: string): string {
  return `%${word.replace(/[\\%_]/gu, (special) => `\\${special}`)}%`;
}

function wordsOf(query: string): readonly string[] {
  return query.trim().split(/\s+/u).filter(Boolean);
}

function taskNamedWith(query: string): SQL {
  const words = wordsOf(query);

  return and(...words.map((word) => ilike(task.name, containing(word)))) ?? sql`false`;
}

function taskNumberedBy(query: string): SQL {
  const words = wordsOf(query);
  const [only] = words;

  const number =
    words.length === 1 && only !== undefined ? typedTaskKeyOf(only)?.number : undefined;

  return number === undefined ? sql`false` : eq(task.number, number);
}

export const taskSearchRead = bindLiveRead(TASK_SEARCH_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: ({ userId, query }) => {
    const numbered = taskNumberedBy(query);

    const found = queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(and(taskReachableBy(userId), or(numbered, taskNamedWith(query))))
      .orderBy(desc(sql`(${numbered}) is true`), desc(task.updatedAt), desc(task.id))
      .limit(TASK_SEARCH_LIMIT);

    return {
      tasks: tasksStatement(userId, sql`${task.id} in (${found})`),
      agents: agentsStatement(userId, sql`${agentTable.taskId} in (${found})`),
    };
  },
});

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

function assignedTo(personId: string): SQL {
  return sql`${task.assigneeId} = ${personId}`;
}

function createdOnlyBy(personId: string): SQL {
  return sql`(${task.userId} = ${personId} and ${task.assigneeId} is distinct from ${personId})`;
}

function agentOfPerson(userId: string, workspaceId: string, personId: string): SQL {
  const reached = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(taskReachableBy(userId), eq(task.organizationId, workspaceId)));

  return sql`(${agentWorksFor(personId, userId)} and ${agentVisibleTo(userId)} and ${agentTable.archivedAt} is null and ${agentTable.taskId} in (${reached}))`;
}

function personTasks(userId: string, workspaceId: string, which: SQL) {
  return queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(taskReachableBy(userId), eq(task.organizationId, workspaceId), which))
    .orderBy(desc(task.updatedAt), desc(task.id))
    .limit(PERSON_PAGE_TASKS);
}

function personAgentTasks(userId: string, workspaceId: string, personId: string) {
  return queryBuilder
    .select({ id: agentTable.taskId })
    .from(agentTable)
    .where(agentOfPerson(userId, workspaceId, personId))
    .orderBy(desc(agentTable.createdAt), desc(agentTable.id))
    .limit(PERSON_PAGE_AGENTS);
}

interface PersonPageParams {
  readonly userId: string;
  readonly workspaceId: string;
  readonly personId: string;
}

function personSubject({ userId, workspaceId, personId }: PersonPageParams): TaskSubject {
  const page = sql`(${personTasks(userId, workspaceId, assignedTo(personId))}) union (${personTasks(userId, workspaceId, createdOnlyBy(personId))}) union (${personAgentTasks(userId, workspaceId, personId)})`;

  return { tasks: sql`${task.id} in (${page})`, agents: sql`${agentTable.taskId} in (${page})` };
}

function personPast({ userId, workspaceId, personId }: PersonPageParams): TaskSubject {
  const ofAgents = queryBuilder
    .select({ id: agentTable.taskId })
    .from(agentTable)
    .where(agentOfPerson(userId, workspaceId, personId));

  const theirs =
    and(
      taskReachableBy(userId),
      eq(task.organizationId, workspaceId),
      or(assignedTo(personId), createdOnlyBy(personId), sql`${task.id} in (${ofAgents})`),
    ) ?? sql`false`;

  const ofTheirs = queryBuilder.select({ id: task.id }).from(task).where(theirs);

  return { tasks: theirs, agents: sql`${agentTable.taskId} in (${ofTheirs})` };
}

function personCounts({ userId, workspaceId, personId }: PersonPageParams, narrowed?: SQL) {
  const theirs = (which: SQL) =>
    sql<number>`(select count(*)::int from ${task} where ${taskReachableBy(userId)} and ${task.organizationId} = ${workspaceId} and ${which})`;

  return liveRowsStatement(
    PERSON_PAGE_READ.parts.counts,
    {
      columns: {
        personId: sql<string>`${personId}::text`,
        assigned: theirs(assignedTo(personId)),
        created: theirs(createdOnlyBy(personId)),
        agents: sql<number>`(select count(*)::int from ${agentTable} where ${agentOfPerson(userId, workspaceId, personId)})`,
      },
    },
    (selection) =>
      queryBuilder
        .select(selection)
        .from(sql`(select 1) as "one"`)
        .where(narrowed ?? sql`true`),
  );
}

function movedInWorkspace(workspaceId: string, moved: SyncMoved): SQL {
  const moving = [taskSync, agentSync, originLinkSync].some((table) =>
    moved.topics(table, TOPIC.WORKSPACE).includes(workspaceId),
  );

  return moving ? sql`true` : sql`false`;
}

const personDelta = subjectDelta(personPast);

export const personPageRead = bindLiveRead(PERSON_PAGE_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: (params) => ({
    counts: personCounts(params),
    ...subjectStatements(params.userId, personSubject(params)),
  }),
  delta: {
    ...personDelta,
    statements: (params, moved) => ({
      counts: personCounts(params, movedInWorkspace(params.workspaceId, moved)),
      ...personDelta.statements(params, moved),
    }),
  },
});
