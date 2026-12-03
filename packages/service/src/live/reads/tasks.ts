import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { sandboxNamedFor } from "@repo/database/models/agent-sandboxes";
import { PULL_REQUEST_OF_AGENT_BRANCH } from "@repo/database/models/agent-store";
import { HANDED_SWITCH_KEY } from "@repo/database/models/handed-switch";
import { taskMadeByRun } from "@repo/database/models/run-tasks";
import { taskBlockedFor, taskBlockIdsFor } from "@repo/database/models/task-block-store";
import {
  agentReachableBy,
  agentVisibleTo,
  chiefOfStaffOfAnother,
  taskReachableBy,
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
  memberSync,
  messagesSync,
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
import { AGENT_BRIEF, type AgentFailure, CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { ORDER } from "@repo/features/live-read";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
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
import { TASK_BLOCK_RELATION, TASK_SETTLED, TASK_STATUS } from "@repo/features/task-wire";
import { SANDBOX_IDLE } from "@repo/sandbox";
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
import { hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { instantParam } from "../../sync/live-param.js";
import type { SyncMoved } from "../../sync/live-query.js";
import { readerAndWorkspaceTopics } from "../../sync/reader-topics.js";
import { failureWordOf, lastSettledAtIn, latestTurnOf, sessionEndedOf } from "../agent-standing.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";

/**
 * tasks.ts -- the plan list bound (`TASK_LIST_READ`): the tasks the account reaches, and every agent of them, with what the list reads each agent's status from, the tables they read, the topics that wake them, and what a reader past a sync id is answered.
 *
 * Two statements, each the same rows and rule of who may read them as the
 * held read (`tasks-app.ts`'s collection, through `listTasks` and
 * `withTaskAgents`), with every archived agent among them, as the desktop asks for them: the tasks with the
 * reader's own pin and read mark and the owner's name, and the agents with their newest
 * turn, when the newest line
 * of the developer's awaiting its turn was written and whether that turn's session ended, when the newest turn to end
 * ended, what each last published and every pull request it opened, the harness its conversation runs on, the
 * Mac a local one runs on, and the names of the members each names. A third, the issues
 * the tasks linked, answers no rows now that a plan links none, and stands
 * because a released desktop follows it. Every column stands
 * under the key `@repo/features/task-list-live` reads it by and every
 * instant as epoch milliseconds. Nothing here reads the clock: an agent's
 * status, which turns on it, is the reader's to read, and so is the order.
 *
 * A reader past a sync id is read the same statements narrowed to the rows
 * what moved could move (`tasksRead`'s `delta`): a plan whose own row,
 * pin, read mark, or block moved, that a moved plan blocks, or that names a
 * moved member, and an agent whose own row or pin moved, whose turn or
 * conversation moved, whose plan moved, that names a moved member or Mac,
 * or that a moved run started. Each keeps its rule of who reads it,
 * so a key another workspace's write moved reads no row.
 */

/** An agent as its live row declares it, which an expression among its columns is typed to. */
type AgentRow = (typeof TASK_LIST_READ.parts.agents.row)["Encoded"];

const starter = alias(user, "starter");
const archiver = alias(user, "archiver");
const assignee = alias(user, "assignee");
const manager = alias(agentTable, "manager");
const subTask = alias(task, "sub_task");

/**
 * One column counting the row's direct children the account reaches, the
 * finished ones (done or canceled) alone where `finished`, over every task
 * rather than those a reader's list holds. As in `taskBlockedFor`, the
 * reached tasks are read in a subquery of their own over `task`, so the
 * child's parent alone names the row the statement reads.
 */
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

/**
 * One column of the task's followers who are members of its workspace, the
 * earliest to follow first, as an array. Note that each follower's id and switch are two arrays in
 * one order rather than one of objects, because building an object calls a
 * function Postgres marks only stable.
 */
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

/**
 * The tasks the account reaches, each with the reader's own pin, its
 * owner's name, whether it waits on an open task the account reaches
 * (`taskBlockedFor`), the tasks it waits on and that wait on it
 * (`taskBlockIdsFor`), and whether an automation's run made it for itself
 * (`taskMadeByRun`), which the run names in the transaction that inserts the
 * task (`automation-runs.ts`'s `runTaskOf`), so the plan's own row moving
 * reads it. Note that `archivedAt` is still answered, as null, because
 * a desktop from before #4541 decodes a row without it as no row: no
 * plan is archived any more, and the column is dropped. The key goes with
 * the minimum supported desktop version, not with a service deploy, since a
 * desktop stays old far longer than a service build runs.
 */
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
        // Note that a Manager the reader does not see, one on a teammate's own GitHub token among them, joins nothing, so the row tells them nothing of it.
        .leftJoin(
          manager,
          and(eq(manager.id, task.managerAgentId), agentReachableBy(userId, manager)),
        )
        .where(and(taskReachableBy(userId), narrowed)),
  );
}

/**
 * The tasks of the account's own pins, whatever their status or age: each
 * it pinned, and each with an agent it pinned. Note that a tab pinned to
 * the sidebar is kept in the window's own storage, never here, so the
 * window reads a pinned tab's task outside the list itself.
 */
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

/**
 * Which tasks the account's list follows live (`tasksRead`), of those it
 * reaches, as `@repo/features/task-list-live`'s `standsLive` reads them:
 * the tasks of its own pins (`pinnedTaskOf`), which Pinned draws whatever
 * their status or age, every task under way, and each Done or Canceled one
 * touched at or after `since`, the instant the service binds from its clock
 * (`TASK_LIVE_WINDOW_MILLIS`), since a live statement reads none.
 */
function liveTaskOf(userId: string, since: Date): SQL {
  return (
    or(
      pinnedTaskOf(userId),
      notInArray(task.status, [...TASK_SETTLED]),
      gte(task.updatedAt, since),
    ) ?? sql`true`
  );
}

/**
 * The agents of the account's live tasks (`liveTaskOf`). As in
 * `subTaskCountOf`, the tasks are read in a subquery of their own over
 * `task`, so the agent's task alone names the row the statement reads.
 */
function liveAgentOf(userId: string, since: Date): SQL {
  const live = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(taskReachableBy(userId), liveTaskOf(userId, since)));

  return inArray(agentTable.taskId, live);
}

/**
 * The agents the account's list follows live: those of its live tasks
 * (`liveAgentOf`), and every agent on no task, as a Manager is, unarchived
 * or archived at or after `since`, so its own page and its chips read where
 * it stands as a task's agent's do.
 */
function listedAgentOf(userId: string, since: Date): SQL {
  const onNoTask = and(
    isNull(agentTable.taskId),
    or(isNull(agentTable.archivedAt), gte(agentTable.archivedAt, since)),
  );

  return or(liveAgentOf(userId, since), onNoTask) ?? sql`false`;
}

/**
 * The issues the tasks linked: none, since a plan links none. A released
 * desktop still follows the statement and decodes its rows, so it stands,
 * answering no rows.
 */
function issuesStatement() {
  return liveRowsStatement(
    TASK_LIST_READ.parts.issues,
    { ordered: false, columns: { id: task.id } },
    (selection) => queryBuilder.select(selection).from(task).where(sql`false`),
  );
}

/** The model, effort, and window of the switch waiting on the agent's turn, off its conversation's row; null where none waits. */
const PENDING_CHOICE = sql`(${conversations.nativeHanded} -> ${HANDED_SWITCH_KEY.PENDING}::text -> 'choice')`;

/**
 * Every agent of a plan the account reaches, archived ones among them, each with its newest turn by
 * the order turns were queued, as `findLatestTurns` reads it, the harness
 * its conversation runs on, the Mac it runs on by its name, as
 * `devicesNamed` reads them, and whether its sandbox stands open: its
 * conversation records the session its sandbox is tagged with, which the
 * claim writes on the conversation's row, so a delta read takes the flip
 * from the log (`movedAgents`) and a pane waiting on the sandbox connects
 * as it lands, and where that sandbox stands (`SANDBOX_STATE_OF_AGENT`),
 * from its row in `agent_sandbox`, on its agent's topic. Note that its read mark is the reader's look at a
 * Manager's chat (`agent_read`), else its start, beside the instant it last
 * said something there (`said_at`), and never marked unread by hand;
 * that a Manager carries the face it wears (`face`) and the part it plays
 * for one member (`managerRole`), which a coder's row holds none of, while
 * the member a Chief of Staff serves stays off the wire;
 * and that the Mac's last beat is not read,
 * because a beat wakes nothing (`deviceSync`) and a window judges a Mac by
 * its own presence read.
 */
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
        // Note that a switch waiting on the agent's turn (`coder-host/switch-pending.ts`) reads as done, off the
        // conversation's row this read joins anyway, so the chip shows the model picked at once.
        model: sql<string>`coalesce(${PENDING_CHOICE} ->> 'model', ${agentTable.model})`,
        effort: sql<string>`coalesce(${PENDING_CHOICE} ->> 'effort', ${agentTable.effort})`,
        contextWindow: sql<
          string | null
        >`case when ${PENDING_CHOICE} is null then ${agentTable.contextWindow} else coalesce(${PENDING_CHOICE} ->> 'contextWindow', ${CONTEXT_WINDOW.LONG}) end`,
        title: agentTable.title,
        kind: agentTable.kind,
        face: agentTable.face,
        managerRole: agentTable.managerRole,
        brief: sql<
          AgentRow["brief"]
        >`case when ${agentTable.prompt} is not null then ${AGENT_BRIEF.PROMPT} when ${agentTable.descriptionSnapshot} is not null then ${AGENT_BRIEF.DESCRIPTION} else ${AGENT_BRIEF.BLANK} end`,
        repository: agentTable.repository,
        sandboxVcpus: SANDBOX_VCPUS_OF_AGENT,
        starterId: agentTable.userId,
        starterName: outerJoined(starter.name),
        startedByAgentId: agentTable.startedByAgentId,
        automationId: agentTable.automationId,
        automationName: sql<string | null>`${agentTable.automationOrigin} ->> 'name'`,
        runId: agentTable.automationRunId,
        runAutomationId: outerJoined(automationRun.automationId),
        archivedBy: agentTable.archivedBy,
        archiverName: outerJoined(archiver.name),
        disabledServers: agentTable.disabledServers,
        published: PULL_REQUEST_OF_AGENT_BRANCH,
        pullRequests: sql<
          AgentRow["pullRequests"]
        >`array(select ${agentPullRequest.pullRequest} from ${agentPullRequest} where ${agentPullRequest.agentId} = ${agentTable.id} order by ${agentPullRequest.createdAt} desc, ${agentPullRequest.number} desc)`,
        startedFrom: agentTable.startedFrom,
        source: agentTable.source,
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
        sandboxOpen: sql<boolean>`${conversations.runtimeSessionId} is not null`,
        permissionMode: agentTable.permissionMode,
        pendingApprovals: PENDING_APPROVALS_OF_AGENT,
        sandboxState: SANDBOX_STATE_OF_AGENT,
        // Note that a boot waiting on its workspace's drive is said as starting with building beside it, since released apps decode the phase strictly.
        bootPhase: sql<WireBootPhase | null>`case when ${agentBootTable.phase} = ${BOOT_PHASE.BUILDING} then ${BOOT_PHASE.STARTING} else ${agentBootTable.phase} end`,
        building: sql<
          true | null
        >`case when ${agentBootTable.phase} = ${BOOT_PHASE.BUILDING} then true else null end`,
        sandboxRunsUntil: SANDBOX_RUNS_UNTIL_OF_AGENT,
        // Note that only Mark as unread on a Manager's chat marks an agent unread by hand (`agent-chat-reads.ts`).
        markedUnread: sql<boolean>`coalesce(${agentRead.markedUnread}, false)`,
      },
      instants: {
        archivedAt: agentTable.archivedAt,
        pinnedAt: outerJoined(agentPin.pinnedAt),
        readThrough: sql<Date>`coalesce(${agentRead.readThrough}, ${agentTable.createdAt})`,
        saidAt: agentTable.saidAt,
        createdAt: agentTable.createdAt,
        cancelRequestedAt: latest.cancelRequestedAt,
        queuedAt: outerJoined(latest.queuedAt),
        startedAt: latest.startedAt,
        settledAt: latest.settledAt,
        leaseUntil: latest.leaseUntil,
        waitsUntil: latest.waitsUntil,
        // Note that a desktop released before the turn record reads a line awaiting its turn by this; null
        // now that the turn the line awaits says it, until the next desktop release is the oldest in use.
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
        .leftJoin(automationRun, eq(automationRun.id, agentTable.automationRunId))
        .leftJoin(archiver, eq(archiver.id, sql`${agentTable.archivedBy} ->> 'userId'`))
        .leftJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .leftJoin(
          agentSandboxTable,
          and(
            eq(agentSandboxTable.sandboxName, sandboxNamedFor(conversations.runtimeSessionId)),
            eq(agentSandboxTable.agentId, agentTable.id),
          ),
        )
        .leftJoin(device, eq(device.id, agentTable.deviceId))
        .leftJoin(agentBootTable, eq(agentBootTable.agentId, agentTable.id))
        .leftJoinLateral(latest, sql`true`)
        .where(
          // An agent on a task is listed only where the account reaches the task too, as a read of it by its id is.
          and(agentVisibleTo(userId), narrowed),
        ),
  );
}

/**
 * The tasks and agents that hold the inbox items `items` selects (a select
 * of `inbox_item.id`), as the task list answers them and on its rule of who
 * reads them, so a holder the account does not reach reads no row: each
 * item's task with every agent of it, as a task's rows are read by its id,
 * and the agent of each item on no task alone.
 */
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

/**
 * The tasks `named` selects (a select of task ids) that the account's live
 * list holds not as of `since` (`liveTaskOf`), as the list answers them and
 * on its rule of who reads them, and every agent of each, archived ones
 * among them, as a read of one task outside the list answers it
 * (`taskRowsRead`); no rows where not `carried`. Note that the live rule is
 * negated through `coalesce`, because a pin of an agent on no task puts a
 * null among the pinned agents' tasks, and `in` over a null answers null
 * for every task it names not, which `not` keeps null.
 */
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

/**
 * The vCPUs the agent's sandbox opens with: its workspace's size, or the
 * default where the workspace chose none. Note that a change of the size wakes the list on
 * the workspace's topic (`movedAgents`), and reaches the agent's sandbox at
 * its next open after it stops.
 */
const SANDBOX_VCPUS_OF_AGENT = sql<number>`coalesce((select ${workspaceSandboxSize.vcpus} from ${workspaceSandboxSize} where ${workspaceSandboxSize.organizationId} = ${agentTable.organizationId}), ${SANDBOX_SIZE.VCPUS})`;

/**
 * Where the agent's current sandbox stands as its row in `agent_sandbox`
 * last recorded it (`@repo/features/agent-sandbox-wire`): none where no
 * row stands, off where it was released or is being, booting while a boot
 * is under way, and otherwise running until `SANDBOX_IDLE` after its last
 * recorded use, which a reader reads against its own clock. The last use is
 * written at most once a minute, so the stop it gives is never later than
 * the sandbox's own, and at most that much earlier.
 */
const SANDBOX_STATE_OF_AGENT = sql<SandboxState | null>`case
  when ${agentSandboxTable.sandboxName} is null then null
  when ${agentSandboxTable.state} <> ${AGENT_SANDBOX_STATE.LIVE} then ${SANDBOX_STATE.OFF}
  when ${agentSandboxTable.bootingSince} is not null then ${SANDBOX_STATE.BOOTING}
  else ${SANDBOX_STATE.RUNNING} end`;

const SANDBOX_STATE_AT_OF_AGENT = sql<Date | null>`coalesce(${agentSandboxTable.bootingSince}, ${agentSandboxTable.usedAt})`;

// Note that the stop is summed as epoch milliseconds, as an instant is read, since adding an interval to a timestamp is not immutable.
const SANDBOX_RUNS_UNTIL_OF_AGENT = sql<number | null>`case
  when ${agentSandboxTable.state} = ${AGENT_SANDBOX_STATE.LIVE} and ${agentSandboxTable.bootingSince} is null
  then floor(extract(epoch from (${agentSandboxTable.usedAt} at time zone 'UTC')) * 1000)::float8 + ${Duration.toMillis(SANDBOX_IDLE)} end`;

/**
 * The asks the agent's runner holds for a member's answer, the oldest first,
 * each as its row keeps it in the wire's shape (`agent_approval.ask`), so
 * the statement calls only immutable functions. Note that the input is
 * carried as its row keeps it, the agent's transcript content, to the
 * members who see the agent alone.
 */
const PENDING_APPROVALS_OF_AGENT = sql<
  AgentRow["pendingApprovals"]
>`array(select ${agentApproval.ask} from ${agentApproval} where ${agentApproval.agentId} = ${agentTable.id} and ${agentApproval.settledAt} is null order by ${agentApproval.createdAt}, ${agentApproval.id})`;

/**
 * The tasks what moved could move: their own rows, the reader's pins and
 * read marks, a block either way, a follower, a plan a moved plan blocks,
 * a plan whose agent's pin moved, a plan a moved plan is or was the child
 * of, whose sub-task count it moves (`TOPIC.TASK_PARENT`), a plan
 * naming a moved member, and a plan under a moved Manager, whose name or
 * face it draws.
 */
function movedPlans(moved: SyncMoved): SQL {
  const tasks = moved.keys(taskSync, task.id);
  const members = moved.keys(userSync, user.id);

  const blockedByMoved = sql`(${queryBuilder
    .select({ id: taskBlock.blockedTaskId })
    .from(taskBlock)
    .where(liveKeysIn(taskBlock.blockerTaskId, tasks))})`;

  // A pin of an agent moves its task into the live set or out of it, so its task is read again.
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

/**
 * The agents what moved could move: their own rows and the reader's pins,
 * those whose turn or conversation moved, those of a moved plan or of one
 * whose pin, or an agent's pin, moved, those naming a moved member or Mac,
 * those a moved run started, and those of a workspace whose sandbox size
 * moved.
 */
function movedAgents(moved: SyncMoved): SQL {
  const agents = moved.keys(agentSync, agentTable.id);
  const members = moved.keys(userSync, user.id);

  // A pin of the reader's, a task's or one of its agents', moves the task into the live set or out of it, so each of its agents is read again.
  const ofPinnedAgent = sql`(${queryBuilder
    .select({ taskId: agentTable.taskId })
    .from(agentTable)
    .where(liveKeysIn(agentTable.id, moved.keys(agentPinSync, agentPin.agentId)))})`;

  return (
    or(
      liveKeysIn(agentTable.id, [
        ...agents,
        ...moved.keys(agentPinSync, agentPin.agentId),
        ...moved.keys(agentReadSync, agentRead.agentId),
        ...moved.keys(agentPullRequestSync, agentPullRequest.agentId),
        ...moved.topics(agentApprovalSync, TOPIC.AGENT),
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
    ) ?? sql`false`
  );
}

/**
 * How many tasks a page of the list's whole answer carries: some 2.5 rows
 * each, the task and its agents, so a page stays near 200 rows, which a
 * phone decodes in some 25 ms (`../live-pages.ts`).
 */
const TASKS_A_PAGE = 80;

/** Every table the task list's statements read, which a write to wakes them. */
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
  agentApprovalSync,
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
  workspaceSandboxSizeSync,
];

/**
 * The agents what moved names, by their own rows or the reader's pins, that
 * are another member's Chief of Staff: rows the reader never held, so none
 * is answered gone to it (`withheld`). Note that it never held one because
 * an agent's part and the member it serves are fixed at its insert, which
 * the database holds (`agent_role_fixed`), so no row it read ever becomes
 * one; the readers of the two the conversion made in place before that are
 * answered whole once (`WithheldHealedAt`).
 */
function withheldAgents(userId: string, moved: SyncMoved) {
  const named = [
    ...moved.keys(agentSync, agentTable.id),
    ...moved.keys(agentPinSync, agentPin.agentId),
  ];

  return liveStatementOf(
    queryBuilder
      .select({ id: agentTable.id })
      .from(agentTable)
      .where(and(liveKeysIn(agentTable.id, named), chiefOfStaffOfAnother(userId))),
  );
}

/**
 * The account's task list (`tasks`): the tasks it reaches and every agent
 * of them, each with the account's pin, the names it
 * shows, and what its status is read from, woken on the account's topic
 * and on each of its workspaces'. A task, a block between two tasks, an
 * agent, a member's name, a Mac's name, or a turn starting or settling
 * names the workspace; the account's pins and read marks, its memberships,
 * and what admits it to a repository name the account. Note that a message
 * wakes no task list, because a streamed step rewrites one every moment and
 * names only its conversation: an awaiting line that moves with no turn
 * starting or settling shows at the hold's end, as do the rename of
 * someone the list names who has left every workspace and a Mac's last
 * beat, which wakes nothing.
 *
 * A reader past a sync id is answered what moved alone: a message or a
 * conversation names only its conversation, so its rows are taken whatever
 * they name, and narrow the agents to the one of that conversation the
 * reader reaches. Its tasks and its agents are each part's own rows, and a
 * write to its account's membership or GitHub access answers it whole.
 * Another member's Chief of Staff is never answered gone, since the reader
 * never held it (`withheldAgents`).
 *
 * It holds the live tasks alone (`liveTaskOf`) and their agents
 * (`liveAgentOf`), as of `liveSince`, which it binds from the clock at
 * each request and answers beside the rows. A task or an agent that leaves
 * the set by a write, its own row's or a pin's, is answered gone; one that
 * only ages out logs nothing, and the reader lets it go itself at the
 * `liveSince` answered (`standsLive`). Beside them it holds every agent on
 * no task the account sees, unarchived or archived since `liveSince`.
 *
 * Beside them, every answer carries the workspaces in which the account
 * reaches any task (`workspacesWithTasks`), on the tasks' own rule, so a
 * window tells a workspace that never had a task from one whose tasks the
 * list does not hold, over every task it reaches rather than the live ones.
 *
 * A whole answer to a build that reads pages comes `TASKS_A_PAGE` tasks at
 * a time, the newest first, each with every agent of it, and the agents on
 * no task on the first page.
 */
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
    whole: [memberSync, githubPersonalTokenSync, githubRepositoryReadSync],
    anyTopic: [messagesSync, conversationsSync],
    own: {
      tasks: [taskSync, { table: taskPinSync, column: taskPin.taskId }],
      agents: [agentSync, { table: agentPinSync, column: agentPin.agentId }],
    },
    withheld: ({ userId }, moved) => ({ agents: withheldAgents(userId, moved) }),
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

        // Note that an agent on no task rides with no task's page, so the first page carries those.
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

/**
 * The task `id` names, or the task of the agent it names, as one statement
 * of the list's: the task itself where `id` is one, or the agent's own
 * task. Note that an agent on no task names no task, so it reads none.
 */
function taskNamedBy(id: string): SQL {
  const ofAgent = queryBuilder
    .select({ taskId: agentTable.taskId })
    .from(agentTable)
    .where(eq(agentTable.id, id));

  return or(eq(task.id, id), sql`${task.id} in (${ofAgent})`) ?? sql`false`;
}

/**
 * One task outside the list a window holds (`taskRows`), by the task or the
 * agent its `id` names: the list's own statements narrowed to that task and
 * every agent of it, or to the agent alone where it stands on no task, on
 * the list's rule of who reads them, so one the account does not reach
 * reads no row. It is read once, as a window opens it, and never followed,
 * so it wakes as the list does.
 */
export const taskRowsRead = bindLiveRead(TASK_ROWS_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: ({ userId, id }) => {
    const ofTask = queryBuilder.select({ id: task.id }).from(task).where(taskNamedBy(id));

    return {
      tasks: tasksStatement(userId, taskNamedBy(id)),
      agents: agentsStatement(
        userId,
        or(eq(agentTable.id, id), sql`${agentTable.taskId} in (${ofTask})`) ?? sql`false`,
      ),
    };
  },
});

/** The task a relation is read from, apart from the row a statement reads. */
const relatedFrom = alias(task, "related_from");

/**
 * The tasks related to the task `id` names: each sub-task of it, its
 * parent, and each task it waits on or holds up. Note that the parent is
 * read off the task itself under an alias of its own, so the statement's
 * row is never shadowed.
 */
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

/**
 * The tasks related to one task (`taskRelations`), by the task its `id`
 * names: the list's own statements narrowed to its sub-tasks, its parent,
 * and the tasks it waits on and holds up, and every agent of them, on the
 * list's rule of who reads them, so a task the account does not reach reads
 * no row. It is read once, as a window opens the task or hangs its card,
 * and never followed, so it wakes as the list does.
 */
export const taskRelationsRead = bindLiveRead(TASK_RELATIONS_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: ({ userId, id }) => {
    const related = queryBuilder.select({ id: task.id }).from(task).where(taskRelatedTo(id));

    return {
      tasks: tasksStatement(userId, taskRelatedTo(id)),
      agents: agentsStatement(userId, sql`${agentTable.taskId} in (${related})`),
    };
  },
});

/** A query that is a task's key (`ACME-42`), its number taken; the prefix is read off the workspace's name, so the number alone is matched and the key's prefix ranked by the window. */
const KEY_QUERY = /^[\p{L}\p{N}]{1,4}-(\d+)$/u;

/** The largest number a task's key may name, Postgres's `integer`. */
const MAX_TASK_NUMBER = 2_147_483_647;

/** An `ILIKE` pattern holding `word` anywhere, its own `%`, `_`, and `\` taken as themselves. */
function containing(word: string): string {
  return `%${word.replace(/[\\%_]/gu, (special) => `\\${special}`)}%`;
}

/** The words of a query, split as the window's search splits them, on white space. */
function wordsOf(query: string): readonly string[] {
  return query.trim().split(/\s+/u).filter(Boolean);
}

/** The tasks whose name holds every word of `query`, whatever its case; none for a query of no words. */
function taskNamedWith(query: string): SQL {
  const words = wordsOf(query);

  return and(...words.map((word) => ilike(task.name, containing(word)))) ?? sql`false`;
}

/**
 * The tasks whose number `query` names, as a key (`ACME-42`) or alone; none
 * for any other query. Note that a number names at most one task of each
 * workspace, so these are few however many tasks the account reaches.
 */
function taskNumberedBy(query: string): SQL {
  const words = wordsOf(query);
  const keyed = words.length === 1 ? (KEY_QUERY.exec(words[0] ?? "")?.[1] ?? words[0]) : undefined;
  const number = keyed !== undefined && /^\d+$/u.test(keyed) ? Number(keyed) : undefined;

  return number === undefined || number > MAX_TASK_NUMBER ? sql`false` : eq(task.number, number);
}

/**
 * A task search (`taskSearch`): the list's own statements narrowed to the
 * tasks its `query` finds among those the account reaches, and every agent
 * of them, on the list's rule of who reads them, so a task the account does
 * not reach is never found: the latest changed of those whose name holds
 * every word of it, at most `TASK_SEARCH_LIMIT`, and each whose number its
 * key names, which no limit leaves out. It is read once, as a window
 * searches, and never followed, so it wakes as the list does. Note that a
 * name is matched by a scan of the account's tasks with no index of its
 * own, as the list itself reads them all.
 */
export const taskSearchRead = bindLiveRead(TASK_SEARCH_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: ({ userId, query }) => {
    const named = queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(and(taskReachableBy(userId), taskNamedWith(query)))
      .orderBy(desc(task.updatedAt), desc(task.id))
      .limit(TASK_SEARCH_LIMIT);

    const numbered = queryBuilder
      .select({ id: task.id })
      .from(task)
      .where(and(taskReachableBy(userId), taskNumberedBy(query)));

    const found = sql`(${named}) union (${numbered})`;

    return {
      tasks: tasksStatement(userId, sql`${task.id} in (${found})`),
      agents: agentsStatement(userId, sql`${agentTable.taskId} in (${found})`),
    };
  },
});

/**
 * When a settled task was finished, as the wire carries an instant, whole
 * epoch milliseconds read at UTC (`live-statement.ts`): its `completedAt`,
 * else its last save for one finished before that was kept.
 */
const FINISHED_AT = sql<number>`floor(extract(epoch from (coalesce(${task.completedAt}, ${task.updatedAt}) at time zone 'UTC')) * 1000)::float8`;

/**
 * The tasks one page of a workspace's settled ones holds (`taskPage`): those
 * the account reaches, Done or Canceled, finished before the cursor where
 * one is named, the newest finished first and by id between those finished
 * at one instant, at most a page of them. Note that the order and the cursor
 * read the instant in whole milliseconds, as the wire carries it, so a task
 * finished within the millisecond of the cursor's is neither read twice nor
 * left out.
 */
function settledPage(userId: string, workspaceId: string, beforeAt: string, beforeId: string) {
  const at = Number(beforeAt);

  const past =
    beforeId === "" || beforeAt === "" || !Number.isFinite(at)
      ? sql`true`
      : sql`(${FINISHED_AT}, ${task.id}) < (${at}::float8, ${beforeId}::uuid)`;

  return queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(
      and(
        taskReachableBy(userId),
        eq(task.organizationId, workspaceId),
        inArray(task.status, [TASK_STATUS.DONE, TASK_STATUS.CANCELED]),
        past,
      ),
    )
    .orderBy(sql`${FINISHED_AT} desc`, sql`${task.id} desc`)
    .limit(SETTLED_PAGE_SIZE);
}

/**
 * One page of a workspace's settled tasks (`taskPage`), past the cursor the
 * reader names: the list's own statements narrowed to the page's tasks and
 * every agent of them, on the list's rule of who reads them, so a task the
 * account does not reach reads no row. It is read once, as a list asks for
 * the page, and never followed, so it wakes as the list does.
 */
export const taskPageRead = bindLiveRead(TASK_PAGE_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: ({ userId, workspaceId, beforeAt, beforeId }) => {
    const page = settledPage(userId, workspaceId, beforeAt, beforeId);

    return {
      tasks: tasksStatement(userId, sql`${task.id} in (${page})`),
      agents: agentsStatement(userId, sql`${agentTable.taskId} in (${page})`),
    };
  },
});

/** Whether a task is assigned to the person. */
function assignedTo(personId: string): SQL {
  return sql`${task.assigneeId} = ${personId}`;
}

/** Whether the person created a task that is not assigned to them, as their page's Created lists it. */
function createdOnlyBy(personId: string): SQL {
  return sql`(${task.userId} = ${personId} and ${task.assigneeId} is distinct from ${personId})`;
}

/** Whether an agent is one the person started, not archived, on a task of the workspace the account reaches. */
function agentOfPerson(userId: string, workspaceId: string, personId: string): SQL {
  const reached = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(taskReachableBy(userId), eq(task.organizationId, workspaceId)));

  return sql`(${agentTable.userId} = ${personId} and ${agentTable.archivedAt} is null and ${agentTable.taskId} in (${reached}))`;
}

/** The newest `PERSON_PAGE_TASKS` of the workspace's tasks the account reaches that `which` holds, by their last save. */
function personTasks(userId: string, workspaceId: string, which: SQL) {
  return queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(taskReachableBy(userId), eq(task.organizationId, workspaceId), which))
    .orderBy(desc(task.updatedAt), desc(task.id))
    .limit(PERSON_PAGE_TASKS);
}

/** The tasks of the person's newest `PERSON_PAGE_AGENTS` agents (`agentOfPerson`). */
function personAgentTasks(userId: string, workspaceId: string, personId: string) {
  return queryBuilder
    .select({ id: agentTable.taskId })
    .from(agentTable)
    .where(agentOfPerson(userId, workspaceId, personId))
    .orderBy(desc(agentTable.createdAt), desc(agentTable.id))
    .limit(PERSON_PAGE_AGENTS);
}

/**
 * A person's tasks and agents in a workspace (`personPage`): how many the
 * account reads of each of their page's sections, and the list's own
 * statements narrowed to a page of their newest tasks and every agent of
 * them, on the list's rule of who reads them, so a task the account does
 * not reach is neither counted nor read. It is read once, as the page asks,
 * and never followed.
 */
export const personPageRead = bindLiveRead(PERSON_PAGE_READ, {
  reads: TASK_LIST_TABLES,
  topics: ({ userId }) => readerAndWorkspaceTopics(userId),
  statements: ({ userId, workspaceId, personId }) => {
    const theirs = (which: SQL) =>
      sql<number>`(select count(*)::int from ${task} where ${taskReachableBy(userId)} and ${task.organizationId} = ${workspaceId} and ${which})`;

    const page = sql`(${personTasks(userId, workspaceId, assignedTo(personId))}) union (${personTasks(userId, workspaceId, createdOnlyBy(personId))}) union (${personAgentTasks(userId, workspaceId, personId)})`;

    return {
      counts: liveRowsStatement(
        PERSON_PAGE_READ.parts.counts,
        {
          columns: {
            personId: sql<string>`${personId}::text`,
            assigned: theirs(assignedTo(personId)),
            created: theirs(createdOnlyBy(personId)),
            agents: sql<number>`(select count(*)::int from ${agentTable} where ${agentOfPerson(userId, workspaceId, personId)})`,
          },
        },
        (selection) => queryBuilder.select(selection).from(sql`(select 1) as "one"`),
      ),
      tasks: tasksStatement(userId, sql`${task.id} in (${page})`),
      agents: agentsStatement(userId, sql`${agentTable.taskId} in (${page})`),
    };
  },
});
