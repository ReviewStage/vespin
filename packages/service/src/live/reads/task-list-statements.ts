import { queryBuilder } from "@repo/database/core/query";
import { joinedAgentScope } from "@repo/database/core/scope";
import { memberQueries, type ScopedQueries } from "@repo/database/core/scoped-db";
import { milestonesOfAgent } from "@repo/database/models/agent-milestones";
import { REPOSITORIES_OF_AGENT } from "@repo/database/models/agent-repositories";
import { sandboxRecordedFor } from "@repo/database/models/agent-sandboxes";
import {
  AGENT_BRIEF_OF_ROW,
  AGENT_RUN_AUTOMATION,
  PULL_REQUEST_ARRAY_OF_AGENT,
  PULL_REQUEST_OF_AGENT_BRANCH,
} from "@repo/database/models/agent-store";
import { fromMessageReachedBy } from "@repo/database/models/from-message";
import { HANDED_SWITCH_KEY } from "@repo/database/models/handed-switch";
import { AGENT_HOME_REPOSITORY, TASK_HOME_REPOSITORY } from "@repo/database/models/home-repository";
import { lastMessagedByReaderAt, lastSettledTurnAt } from "@repo/database/models/message-reads";
import { agentWorksForSeenBy } from "@repo/database/models/origins";
import { taskMadeByRun } from "@repo/database/models/run-tasks";
import { taskBlockedFor, taskBlockIdsFor } from "@repo/database/models/task-block-store";
import { MANAGER_IS_PRIVATE, taskReadableBy } from "@repo/database/models/workspace-store";
import {
  agentPin,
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
import { inboxItem } from "@repo/database/schemas/inbox";
import { task } from "@repo/database/schemas/task";
import { workspaceSandboxSize } from "@repo/database/schemas/workspace-sandbox-size";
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
import { AGENT_MACHINE, type AgentFailure, CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { NO_TASK_OWNER, TASK_LIST_READ } from "@repo/features/task-list-live";
import { TASK_BLOCK_RELATION, TASK_SETTLED } from "@repo/features/task-wire";
import { SANDBOX_CAPABILITY, SANDBOX_LEASE_TTL, type SandboxCapability } from "@repo/sandbox";
import { SANDBOX_PROVIDER_KEYS, Viewer } from "@repo/wire";
import {
  and,
  asc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Duration } from "effect";
import { failureWordOf } from "../../agents/coder-host/status.js";
import { sandboxLacks } from "../../agents/machine/in-sandbox.js";
import { UNCHOSEN_SANDBOX_VCPUS } from "../../agents/sandbox-home.js";
import { latestTurnOf, sessionEndedOf } from "../agent-standing.js";
import { liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { TASK_ADMISSION_TABLES } from "./task-reach.js";

type AgentRow = (typeof TASK_LIST_READ.parts.agents.row)["Encoded"];

const starter = alias(user, "starter");

const archiver = alias(user, "archiver");

const assignee = alias(user, "assignee");

const manager = alias(agentTable, "manager");

const subTask = alias(task, "sub_task");

function subTaskCountOf(db: ScopedQueries, finished: boolean): SQL<number> {
  const reached = db.selectTasks({ id: task.id });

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
        taskReadableBy(taskFollower.userId),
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

export function tasksStatement(db: ScopedQueries, userId: string, narrowed?: SQL) {
  return liveRowsStatement(
    TASK_LIST_READ.parts.tasks,
    {
      ordered: false,
      columns: {
        id: task.id,
        archivedAt: sql<null>`null::bigint`,
        workspaceId: task.organizationId,
        name: task.name,
        repository: TASK_HOME_REPOSITORY,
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
        subTaskCount: subTaskCountOf(db, false),
        finishedSubTaskCount: subTaskCountOf(db, true),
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
      db
        .selectTasks(selection, narrowed)
        .leftJoin(taskPin, and(eq(taskPin.taskId, task.id), eq(taskPin.userId, userId)))
        .leftJoin(taskRead, and(eq(taskRead.taskId, task.id), eq(taskRead.userId, userId)))
        .leftJoin(user, eq(user.id, task.userId))
        .leftJoin(assignee, eq(assignee.id, task.assigneeId))
        .leftJoin(
          manager,
          and(
            eq(manager.id, task.managerAgentId),
            joinedAgentScope(Viewer.cases.Member.make({ userId }), manager),
          ),
        ),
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

export function liveTaskOf(userId: string, since: Date): SQL {
  return (
    or(
      pinnedTaskOf(userId),
      notInArray(task.status, [...TASK_SETTLED]),
      gte(task.updatedAt, since),
    ) ?? sql`true`
  );
}

function liveAgentOf(db: ScopedQueries, userId: string, since: Date): SQL {
  return inArray(agentTable.taskId, db.selectTasks({ id: task.id }, liveTaskOf(userId, since)));
}

export function listedAgentOf(db: ScopedQueries, userId: string, since: Date): SQL {
  const onNoTask = and(
    isNull(agentTable.taskId),
    or(isNull(agentTable.archivedAt), gte(agentTable.archivedAt, since)),
  );

  return or(liveAgentOf(db, userId, since), onNoTask) ?? sql`false`;
}

export function issuesStatement() {
  return liveRowsStatement(
    TASK_LIST_READ.parts.issues,
    { ordered: false, columns: { id: task.id } },
    (selection) => queryBuilder.select(selection).from(task).where(sql`false`),
  );
}

function sandboxOfAgentLacks(capability: SandboxCapability): SQL<boolean> {
  const lacking = Object.values(AGENT_MACHINE).flatMap((machine) =>
    [null, ...SANDBOX_PROVIDER_KEYS].flatMap((sandboxProvider) =>
      sandboxLacks({ machine, sandboxProvider }, capability)
        ? [
            and(
              eq(agentTable.machine, machine),
              sandboxProvider === null
                ? isNull(agentTable.sandboxProvider)
                : eq(agentTable.sandboxProvider, sandboxProvider),
            ),
          ]
        : [],
    ),
  );

  return sql<boolean>`coalesce(${or(...lacking) ?? sql`false`}, false)`;
}

const PENDING_CHOICE = sql`(${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text -> 'choice')`;

const LIVE_COLUMNS = {
  model: sql<string>`coalesce(${PENDING_CHOICE} ->> 'model', ${agentTable.model})`,
  effort: sql<string>`coalesce(${PENDING_CHOICE} ->> 'effort', ${agentTable.effort})`,
  milestones: milestonesOfAgent<AgentRow["milestones"]>(),
};

export const HELD_COLUMNS = {
  model: sql<string>`${agentTable.model}`,
  effort: sql<string>`${agentTable.effort}`,
  milestones: sql<AgentRow["milestones"]>`'{}'::jsonb[]`,
};

export function agentsStatement(
  db: ScopedQueries,
  userId: string,
  narrowed?: SQL,
  { model, effort, milestones }: typeof LIVE_COLUMNS = LIVE_COLUMNS,
) {
  const latest = latestTurnOf(agentTable.conversationId, "latest_turn");

  return liveRowsStatement(
    TASK_LIST_READ.parts.agents,
    {
      ordered: false,
      columns: {
        id: agentTable.id,
        taskId: agentTable.taskId,
        workspaceId: agentTable.organizationId,
        model,
        effort,
        contextWindow: sql<
          string | null
        >`case when ${PENDING_CHOICE} is null then ${agentTable.contextWindow} else coalesce(${PENDING_CHOICE} ->> 'contextWindow', ${CONTEXT_WINDOW.LONG}) end`,
        title: agentTable.title,
        kind: agentTable.kind,
        face: agentTable.face,
        managerRole: agentTable.managerRole,
        isPrivate: MANAGER_IS_PRIVATE,
        brief: AGENT_BRIEF_OF_ROW,
        repository: AGENT_HOME_REPOSITORY,
        repositories: REPOSITORIES_OF_AGENT,
        cwd: agentTable.cwd,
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
        milestones,
        startedFrom: agentTable.startedFrom,
        source: agentTable.source,
        fromMessage: fromMessageReachedBy(userId, agentTable.fromMessage),
        runtime: sql<
          typeof conversations.runtime._.data | null
        >`coalesce(${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text ->> 'to', ${conversations.runtime})`,
        machine: sql<string | null>`${agentTable.machine}`,
        deviceId: agentTable.deviceId,
        deviceName: outerJoined(device.name),
        portsUnavailable: sandboxOfAgentLacks(SANDBOX_CAPABILITY.PORTS),
        interactiveUnavailable: sandboxOfAgentLacks(SANDBOX_CAPABILITY.INTERACTIVE),
        takeoverUnavailable: sandboxOfAgentLacks(SANDBOX_CAPABILITY.DRIVE_FORK),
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
        credentialSource: agentTable.credentialSource,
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
        messagedAt: lastMessagedByReaderAt(agentTable.conversationId, userId),
        createdAt: agentTable.createdAt,
        cancelRequestedAt: latest.cancelRequestedAt,
        queuedAt: outerJoined(latest.queuedAt),
        startedAt: latest.startedAt,
        settledAt: latest.settledAt,
        leaseUntil: latest.leaseUntil,
        waitsUntil: latest.waitsUntil,
        awaitingLineAt: sql<Date | null>`null::timestamptz`,
        lastSettledAt: lastSettledTurnAt(agentTable.conversationId),
        sandboxStateAt: SANDBOX_STATE_AT_OF_AGENT,
      },
    },
    (selection) =>
      db
        .selectAgents(selection, narrowed)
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
        .leftJoinLateral(latest, sql`true`),
  );
}

export function inboxHoldersStatements(userId: string, items: SQL) {
  const db = memberQueries(userId);

  const held = (column: typeof inboxItem.taskId | typeof inboxItem.agentId) =>
    sql`(select ${column} from ${inboxItem} where ${inboxItem.id} in (${items}))`;

  return {
    tasks: tasksStatement(db, userId, sql`${task.id} in ${held(inboxItem.taskId)}`),
    agents: agentsStatement(
      db,
      userId,
      sql`(${agentTable.taskId} in ${held(inboxItem.taskId)} or ${agentTable.id} in ${held(inboxItem.agentId)})`,
    ),
  };
}

export function inboxOutsideStatements(userId: string, named: SQL, since: Date, carried: boolean) {
  const db = memberQueries(userId);

  const outside = carried
    ? sql`(${task.id} in (${named}) and not coalesce(${liveTaskOf(userId, since)}, false))`
    : sql`false`;

  const outsideTasks = db.selectTasks({ id: task.id }, outside);

  return {
    outsideTasks: tasksStatement(db, userId, outside),
    outsideAgents: agentsStatement(
      db,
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

export const TASK_LIST_READS = [
  taskBlockSync,
  taskFollowerSync,
  taskPinSync,
  taskReadSync,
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
  workspaceSandboxSizeSync,
];

export const TASK_LIST_TABLES = [taskSync, agentSync, ...TASK_LIST_READS, ...TASK_ADMISSION_TABLES];
