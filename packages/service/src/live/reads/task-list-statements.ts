import { queryBuilder } from "@repo/database/core/query";
import { joinedAgentScope } from "@repo/database/core/scope";
import { memberQueries, type ScopedQueries } from "@repo/database/core/scoped-db";
import { AGENT_BOOT } from "@repo/database/models/agent-boot-columns";
import { milestonesOfAgent } from "@repo/database/models/agent-milestones";
import { REPOSITORIES_OF_AGENT } from "@repo/database/models/agent-repositories";
import { sandboxRecordedFor } from "@repo/database/models/agent-sandboxes";
import { AGENT_BRIEF_OF_ROW, AGENT_RUN_AUTOMATION } from "@repo/database/models/agent-store";
import { followerOf } from "@repo/database/models/follower-rows";
import { fromMessageReachedBy } from "@repo/database/models/from-message";
import { HANDED_SWITCH_KEY } from "@repo/database/models/handed-switch";
import {
  AGENT_HOME_BRANCH,
  AGENT_HOME_REPOSITORY,
  TASK_HOME_REPOSITORY,
} from "@repo/database/models/home-repository";
import { lastSettledTurnAt } from "@repo/database/models/message-reads";
import { agentWorksForSeenBy, originRunReachedBy } from "@repo/database/models/origins";
import { readersMarkOn } from "@repo/database/models/read-state";
import { taskMadeByRun } from "@repo/database/models/run-tasks";
import { taskBlockedFor, taskBlockIdsFor } from "@repo/database/models/task-block-store";
import { pinIsOn } from "@repo/database/models/user-pin-store";
import { CHOSEN_SANDBOX_VCPUS } from "@repo/database/models/workspace-sandbox-size-store";
import { MANAGER_IS_PRIVATE, taskReadableBy } from "@repo/database/models/workspace-store";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import {
  agentPullRequest,
  conversations,
  device,
  follower,
  readState,
  userPin,
} from "@repo/database/schemas";
import { agentTable, type StoredPullRequest } from "@repo/database/schemas/agent";
import { agentApproval } from "@repo/database/schemas/agent-approval";
import { AGENT_SANDBOX_STATE, agentSandboxTable } from "@repo/database/schemas/agent-sandbox";
import { member, organization, user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { originLink } from "@repo/database/schemas/origin";
import { task } from "@repo/database/schemas/task";
import { FOLLOWER_TARGET } from "@repo/database/storage-vocabulary";
import {
  agentApprovalSync,
  agentMilestoneSync,
  agentPullRequestSync,
  agentSandboxSync,
  agentSync,
  automationRunSync,
  automationSync,
  conversationsSync,
  deviceSync,
  followerSync,
  messagesSync,
  organizationSync,
  originLinkSync,
  readStateSync,
  taskBlockSync,
  taskSync,
  turnsSync,
  userPinSync,
  userSync,
} from "@repo/database/sync/tables";
import { USER_PIN_TARGET } from "@repo/database/user-pin-vocabulary";
import { BOOT_PHASE, type WireBootPhase } from "@repo/features/agent-boot";
import { SANDBOX_STATE, type SandboxState } from "@repo/features/agent-sandbox-wire";
import { type AgentFailure, CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { NO_OWNER } from "@repo/features/owner-wire";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { TASK_BLOCK_RELATION, TASK_SETTLED } from "@repo/features/task-wire";
import { SANDBOX_STOP_AFTER } from "@repo/sandbox";
import { Viewer } from "@repo/wire";
import {
  and,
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
import { UNCHOSEN_SANDBOX_VCPUS } from "../../agents/sandbox-home.js";
import { latestTurnOf, sessionEndedOf } from "../agent-standing.js";
import { RETIRED_PART } from "../live-parts.js";
import { liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { TASK_ADMISSION_TABLES } from "./task-reach.js";

type AgentRow = (typeof TASK_LIST_READ.parts.agents.row)["Encoded"];

const starter = alias(user, "starter");

const archiver = alias(user, "archiver");

const assignee = alias(user, "assignee");

const manager = alias(agentTable, "manager");

const subTask = alias(task, "sub_task");

function subTasksOf(db: ScopedQueries) {
  const reached = db.selectTasks({ id: task.id });

  return queryBuilder
    .select({
      count: sql<number>`count(*)::int`.as("count"),
      finished:
        sql<number>`(count(*) filter (where ${inArray(subTask.status, [...TASK_SETTLED])}))::int`.as(
          "finished",
        ),
    })
    .from(subTask)
    .where(and(eq(subTask.parentTaskId, task.id), inArray(subTask.id, reached)))
    .as("sub_tasks");
}

function followersOf() {
  const followerOrder = sql`order by ${follower.createdAt}, ${follower.userId}`;

  return queryBuilder
    .select({
      ids: sql<string[] | null>`coalesce(array_agg(${follower.userId} ${followerOrder}), '{}')`.as(
        "ids",
      ),
      machines: sql<
        boolean[] | null
      >`coalesce(array_agg(${follower.machines} ${followerOrder}), '{}')`.as("machines"),
    })
    .from(follower)
    .where(
      and(
        followerOf(FOLLOWER_TARGET.TASK, task.id),
        taskReadableBy(follower.userId),
        exists(
          queryBuilder
            .select({ one: sql`1` })
            .from(member)
            .where(
              and(
                eq(member.userId, follower.userId),
                eq(member.organizationId, task.organizationId),
              ),
            ),
        ),
      ),
    )
    .as("followers");
}

export function tasksStatement(db: ScopedQueries, userId: string, narrowed?: SQL) {
  const subTasks = subTasksOf(db);
  const followers = followersOf();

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
        ownerId: sql<string>`coalesce(${task.userId}, ${NO_OWNER})`,
        ownerName: outerJoined(user.name),
        assigneeId: task.assigneeId,
        assigneeName: outerJoined(assignee.name),
        managerAgentId: outerJoined(manager.id),
        managerName: sql<string | null>`coalesce(${manager.title}, ${manager.model})`,
        managerFace: outerJoined(manager.face),
        pinPosition: userPin.position,
        status: task.status,
        priority: task.priority,
        number: task.number,
        creatorActor: task.creatorActor,
        creatorAgentId: task.creatorAgentId,
        fromMessage: fromMessageReachedBy(userId, task.fromMessage),
        originRun: originRunReachedBy(
          Viewer.cases.Member.make({ userId }),
          originLink.taskId,
          task.id,
        ),
        parentTaskId: task.parentTaskId,
        subTaskCount: subTasks.count,
        finishedSubTaskCount: subTasks.finished,
        mode: task.mode,
        blocked: sql<boolean>`${taskBlockedFor(userId)}`,
        blockedBy: taskBlockIdsFor(userId, TASK_BLOCK_RELATION.BLOCKED_BY),
        blocks: taskBlockIdsFor(userId, TASK_BLOCK_RELATION.BLOCKS),
        madeByRun: sql<boolean>`${taskMadeByRun(task.id)}`,
        markedUnread: sql<boolean>`coalesce(${readState.markedUnread}, false)`,
        followerIds: followers.ids,
        followerMachines: followers.machines,
      },
      instants: {
        pinnedAt: outerJoined(userPin.pinnedAt),
        readThrough: sql<Date>`coalesce(${readState.readThrough}, ${task.readThrough}, ${task.createdAt})`,
        completedAt: task.completedAt,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
      },
    },
    (selection) =>
      db
        .selectTasks(selection, narrowed)
        .leftJoin(userPin, and(eq(userPin.userId, userId), pinIsOn(USER_PIN_TARGET.TASK, task.id)))
        .leftJoin(readState, readersMarkOn({ userId }, READ_STATE_TARGET.TASK, task.id))
        .leftJoin(user, eq(user.id, task.userId))
        .leftJoin(assignee, eq(assignee.id, task.assigneeId))
        .leftJoin(
          manager,
          and(
            eq(manager.id, task.managerAgentId),
            joinedAgentScope(Viewer.cases.Member.make({ userId }), manager),
          ),
        )
        .crossJoinLateral(subTasks)
        .crossJoinLateral(followers),
  );
}

function pinnedTaskOf(userId: string): SQL {
  const pinnedAgentTasks = queryBuilder
    .select({ taskId: agentTable.taskId })
    .from(userPin)
    .innerJoin(agentTable, eq(agentTable.id, userPin.targetId))
    .where(and(eq(userPin.userId, userId), eq(userPin.targetKind, USER_PIN_TARGET.AGENT)));

  return (
    or(
      exists(
        queryBuilder
          .select({ one: sql`1` })
          .from(userPin)
          .where(and(eq(userPin.userId, userId), pinIsOn(USER_PIN_TARGET.TASK, task.id))),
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

function listedAgentWhere(onLiveTask: SQL, since: Date): SQL {
  const onNoTask = and(
    isNull(agentTable.taskId),
    or(isNull(agentTable.archivedAt), gte(agentTable.archivedAt, since)),
  );

  return or(onLiveTask, onNoTask) ?? sql`false`;
}

export function listedAgentOf(db: ScopedQueries, userId: string, since: Date): SQL {
  const liveTasks = db.selectTasks({ id: task.id }, liveTaskOf(userId, since));

  return listedAgentWhere(inArray(agentTable.taskId, liveTasks), since);
}

export function movedAgentListedOf(db: ScopedQueries, userId: string, since: Date): SQL {
  const itsLiveTask = db.selectTasks(
    { id: task.id },
    and(eq(task.id, agentTable.taskId), liveTaskOf(userId, since)),
  );

  return listedAgentWhere(exists(itsLiveTask), since);
}

export function issuesStatement() {
  return RETIRED_PART;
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

function pullRequestsOf() {
  const newestFirst = sql`order by ${agentPullRequest.createdAt} desc, ${agentPullRequest.number} desc`;

  const onHomeBranch = sql`lower(${agentPullRequest.repository}) = lower(${AGENT_HOME_REPOSITORY}) and ${agentPullRequest.headBranch} = ${AGENT_HOME_BRANCH}`;

  return queryBuilder
    .select({
      listed: sql<
        AgentRow["pullRequests"]
      >`coalesce(array_agg(${agentPullRequest.pullRequest} || jsonb_build_object('repository', ${agentPullRequest.repository}) ${newestFirst}), '{}')`.as(
        "listed",
      ),
      published:
        sql<StoredPullRequest | null>`(array_agg(${agentPullRequest.pullRequest} ${newestFirst}) filter (where ${onHomeBranch}))[1]`.as(
          "published",
        ),
    })
    .from(agentPullRequest)
    .where(eq(agentPullRequest.agentId, agentTable.id))
    .as("pull_requests");
}

export function agentsStatement(
  db: ScopedQueries,
  userId: string,
  narrowed?: SQL,
  { model, effort, milestones }: typeof LIVE_COLUMNS = LIVE_COLUMNS,
) {
  const latest = latestTurnOf(agentTable.conversationId, "latest_turn");
  const pullRequests = pullRequestsOf();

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
        fallbackModel: sql<
          string | null
        >`case when ${PENDING_CHOICE} is null then ${agentTable.fallbackModel} end`,
        contextWindow: sql<
          string | null
        >`case when ${PENDING_CHOICE} is null then ${agentTable.contextWindow} else coalesce(${PENDING_CHOICE} ->> 'contextWindow', ${CONTEXT_WINDOW.LONG}) end`,
        title: agentTable.title,
        kind: agentTable.kind,
        messagedAt: sql<null>`null::bigint`,
        personalName: agentTable.personalName,
        face: agentTable.face,
        background: agentTable.background,
        managerRole: agentTable.managerRole,
        isPrivate: MANAGER_IS_PRIVATE,
        brief: AGENT_BRIEF_OF_ROW,
        repository: AGENT_HOME_REPOSITORY,
        repositories: REPOSITORIES_OF_AGENT,
        cwd: agentTable.cwd,
        sandboxVcpus: SANDBOX_VCPUS_OF_AGENT,
        starterId: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`,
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
        published: pullRequests.published,
        pullRequests: pullRequests.listed,
        milestones,
        startedFrom: agentTable.startedFrom,
        source: agentTable.source,
        fromMessage: fromMessageReachedBy(userId, agentTable.fromMessage),
        originRun: originRunReachedBy(
          Viewer.cases.Member.make({ userId }),
          originLink.agentId,
          agentTable.id,
        ),
        runtime: sql<
          typeof conversations.runtime._.data | null
        >`coalesce(${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text ->> 'to', ${conversations.runtime})`,
        machine: sql<string | null>`${agentTable.machine}`,
        deviceId: agentTable.deviceId,
        deviceName: outerJoined(device.name),
        pinPosition: userPin.position,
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
        bootPhase: sql<WireBootPhase | null>`case when ${AGENT_BOOT.PHASE} = ${BOOT_PHASE.BUILDING} then ${BOOT_PHASE.STARTING} else ${AGENT_BOOT.PHASE} end`,
        sandboxRunsUntil: SANDBOX_RUNS_UNTIL_OF_AGENT,
        markedUnread: sql<boolean>`coalesce(${readState.markedUnread}, false)`,
        notice: sql<
          AgentRow["notice"]
        >`case when ${agentTable.notice} ->> 'to' = ${userId} then ${agentTable.notice} end`,
      },
      instants: {
        archivedAt: agentTable.archivedAt,
        pinnedAt: outerJoined(userPin.pinnedAt),
        readThrough: sql<Date>`coalesce(${readState.readThrough}, ${agentTable.createdAt})`,
        saidAt: agentTable.saidAt,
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
        .leftJoin(
          userPin,
          and(eq(userPin.userId, userId), pinIsOn(USER_PIN_TARGET.AGENT, agentTable.id)),
        )
        .leftJoin(readState, readersMarkOn({ userId }, READ_STATE_TARGET.AGENT, agentTable.id))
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
        .leftJoin(organization, eq(organization.id, agentTable.organizationId))
        .leftJoin(device, eq(device.id, agentTable.deviceId))
        .leftJoinLateral(latest, sql`true`)
        .crossJoinLateral(pullRequests),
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

const SANDBOX_VCPUS_OF_AGENT = sql<number>`coalesce(${CHOSEN_SANDBOX_VCPUS}, ${UNCHOSEN_SANDBOX_VCPUS})`;

const SANDBOX_STATE_OF_AGENT = sql<SandboxState | null>`case
  when ${agentSandboxTable.sandboxName} is null then null
  when ${agentSandboxTable.state} <> ${AGENT_SANDBOX_STATE.LIVE} then ${SANDBOX_STATE.OFF}
  when ${agentSandboxTable.bootingSince} is not null then ${SANDBOX_STATE.BOOTING}
  else ${SANDBOX_STATE.RUNNING} end`;

const SANDBOX_STATE_AT_OF_AGENT = sql<Date | null>`coalesce(${agentSandboxTable.bootingSince}, ${agentSandboxTable.usedAt})`;

const SANDBOX_RUNS_UNTIL_OF_AGENT = sql<number | null>`case
  when ${agentSandboxTable.state} = ${AGENT_SANDBOX_STATE.LIVE} and ${agentSandboxTable.bootingSince} is null
  then floor(extract(epoch from (${agentSandboxTable.usedAt} at time zone 'UTC')) * 1000)::float8 + ${Duration.toMillis(SANDBOX_STOP_AFTER)} end`;

const PENDING_APPROVALS_OF_AGENT = sql<
  AgentRow["pendingApprovals"]
>`array(select ${agentApproval.ask} from ${agentApproval} where ${agentApproval.agentId} = ${agentTable.id} and ${agentApproval.settledAt} is null order by ${agentApproval.createdAt}, ${agentApproval.id})`;

export const TASK_LIST_READS = [
  taskBlockSync,
  followerSync,
  readStateSync,
  userPinSync,
  agentPullRequestSync,
  agentMilestoneSync,
  agentApprovalSync,
  originLinkSync,
  readStateSync,
  agentSandboxSync,
  automationSync,
  automationRunSync,
  userSync,
  turnsSync,
  messagesSync,
  conversationsSync,
  deviceSync,
  organizationSync,
];

export const TASK_LIST_TABLES = [taskSync, agentSync, ...TASK_LIST_READS, ...TASK_ADMISSION_TABLES];
