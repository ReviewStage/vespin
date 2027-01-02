import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
  readingUnknownAs,
} from "@repo/wire";
import { managerBackgroundSchema } from "@repo/wire/agents";
import { Schema as EffectSchema } from "effect";
import { AGENT_PERMISSION_MODE, agentPendingApprovalSchema } from "./agent-approval-wire.js";
import { BOOT_PHASE, WIRE_BOOT_PHASES } from "./agent-boot.js";
import { agentSandboxSchema } from "./agent-sandbox-wire.js";
import {
  agentAtWork,
  agentStatusOf,
  type StatusStart,
  type StatusTurn,
  startingGraceEnd,
  turnHeld,
  turnStoppable,
} from "./agent-status.js";
import { agentTurnView, archivedByView } from "./agent-turn-view.js";
import {
  AGENT_BRIEF,
  AGENT_CREDENTIAL_SOURCE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentArchivedBy,
  type AgentPullRequest,
  type AgentStatus,
  type AgentSummary,
  type AgentTurn,
  agentArchiverSchema,
  agentFailureSchema,
  agentMilestoneSchema,
  agentOwnerOf,
  agentPullRequestSchema,
  agentSourceSchema,
  agentSummarySchema,
  CONTEXT_WINDOW,
  closedToSome,
  fromMessageSchema,
  type ListedAgent,
  listedAgentSchema,
  MANAGER_ROLE,
  managerNoticeSchema,
  modelFallbackOf,
  NATIVE_AGENT_RUNTIMES,
  originRunSchema,
} from "./agent-wire.js";
import { agentServerNamed } from "./integration-wire.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY, SEARCH_LIVE_READ } from "./live-wire.js";
import { managerFaceSchema } from "./manager-face.js";
import { NO_OWNER } from "./owner-wire.js";
import { readMarkOf } from "./read-mark.js";
import { SANDBOX_SIZE } from "./sandbox-size.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber } from "./service-wire.js";
import {
  agentMarkedPullRequest,
  newestStarted,
  standingFailures,
  taskPullRequestLines,
} from "./task-agents-model.js";
import {
  DESCRIPTION_ACTOR,
  type HeldTaskListAnswer,
  type HeldTaskSummary,
  isTaskSettled,
  type ListedPullRequest,
  RELEASED_CLIENT_TASK_LINES,
  type TaskAgentLine,
  type TaskAgentPin,
  type TaskAgentsSummary,
  type TaskListAnswer,
  type TaskOrigin,
  type TaskPullRequestLine,
  type TaskPullRequests,
  type TaskRunsOn,
  type TaskSummary,
  taskFinishedAt,
  taskPriorityReadSchema,
  taskStatusReadSchema,
  taskSummarySchema,
} from "./task-wire.js";

const plan = taskSummarySchema.fields;

const taskLiveRowSchema = EffectSchema.Struct({
  id: plan.id,
  archivedAt: EffectSchema.optionalKey(EffectSchema.Null),
  workspaceId: plan.workspaceId,
  name: plan.name,
  repository: plan.repository,
  ownerId: EffectSchema.String,
  ownerName: EffectSchema.NullOr(EffectSchema.String),
  assigneeId: EffectSchema.NullOr(EffectSchema.String),
  assigneeName: EffectSchema.NullOr(EffectSchema.String),
  managerAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  managerName: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  managerFace: EffectSchema.optionalKey(EffectSchema.NullOr(managerFaceSchema)),
  pinnedAt: EffectSchema.NullOr(countedNumber),
  pinPosition: EffectSchema.NullOr(EffectSchema.String),
  readThrough: EffectSchema.optionalKey(countedNumber),
  markedUnread: EffectSchema.optionalKey(EffectSchema.Boolean),
  completedAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  createdAt: countedNumber,
  updatedAt: countedNumber,
  status: taskStatusReadSchema,
  priority: taskPriorityReadSchema,
  number: EffectSchema.optionalKey(EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1))),
  creatorActor: EffectSchema.optionalKey(
    literalsReadingUnknown(
      [DESCRIPTION_ACTOR.DEVELOPER, DESCRIPTION_ACTOR.AGENT],
      DESCRIPTION_ACTOR.DEVELOPER,
    ),
  ),
  creatorAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  fromMessage: optionalReadingUnknown(EffectSchema.NullOr(fromMessageSchema)),
  originRun: optionalReadingUnknown(EffectSchema.NullOr(originRunSchema)),
  parentTaskId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  subTaskCount: EffectSchema.optionalKey(EffectSchema.Int),
  finishedSubTaskCount: EffectSchema.optionalKey(EffectSchema.Int),
  mode: plan.mode,
  blocked: EffectSchema.optionalKey(EffectSchema.Boolean),
  blockedBy: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  blocks: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  madeByRun: EffectSchema.optionalKey(EffectSchema.Boolean),
  followerIds: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Array(EffectSchema.String)),
  ),
  followerMachines: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Array(EffectSchema.Boolean)),
  ),
});

const archiveLiveSchema = EffectSchema.Struct({
  by: itemKind(agentArchiverSchema),
  userId: EffectSchema.String,
  agentId: EffectSchema.optionalKey(EffectSchema.String),
  agentName: EffectSchema.optionalKey(EffectSchema.String),
  reason: EffectSchema.optionalKey(EffectSchema.String),
  withTask: EffectSchema.optionalKey(EffectSchema.Boolean),
});

const agentLiveRowSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
  workspaceId: EffectSchema.String,
  model: EffectSchema.String,
  effort: EffectSchema.String,
  contextWindow: EffectSchema.NullOr(EffectSchema.String),
  title: EffectSchema.NullOr(EffectSchema.String),
  kind: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(AGENT_KIND), AGENT_KIND.CODER),
  ),
  brief: literalsReadingUnknown(Object.values(AGENT_BRIEF), AGENT_BRIEF.PROMPT),
  repository: listedAgentSchema.fields.repository,
  repositories: listedAgentSchema.fields.repositories,
  cwd: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  sandboxVcpus: EffectSchema.optionalKey(countedNumber),
  starterId: EffectSchema.String,
  starterName: EffectSchema.NullOr(EffectSchema.String),
  worksFor: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  startedByAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  automationId: EffectSchema.NullOr(EffectSchema.String),
  automationName: EffectSchema.NullOr(EffectSchema.String),
  runId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  runAutomationId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  archivedAt: EffectSchema.NullOr(countedNumber),
  archivedBy: readingUnknownAs(EffectSchema.NullOr(archiveLiveSchema), null),
  archiverName: EffectSchema.NullOr(EffectSchema.String),
  disabledServers: EffectSchema.NullOr(EffectSchema.Array(EffectSchema.String)),
  published: EffectSchema.NullOr(agentPullRequestSchema),
  pullRequests: EffectSchema.optionalKey(EffectSchema.Array(agentPullRequestSchema)),
  milestones: EffectSchema.optionalKey(arrayReadingKnown(agentMilestoneSchema)),
  startedFrom: EffectSchema.NullOr(agentSummarySchema.fields.from.schema),
  source: optionalReadingUnknown(EffectSchema.NullOr(agentSourceSchema)),
  fromMessage: optionalReadingUnknown(EffectSchema.NullOr(fromMessageSchema)),
  originRun: optionalReadingUnknown(EffectSchema.NullOr(originRunSchema)),
  pinnedAt: EffectSchema.NullOr(countedNumber),
  pinPosition: EffectSchema.NullOr(EffectSchema.String),
  readThrough: EffectSchema.optionalKey(countedNumber),
  markedUnread: EffectSchema.optionalKey(EffectSchema.Boolean),
  saidAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  notice: optionalReadingUnknown(EffectSchema.NullOr(managerNoticeSchema)),
  messagedAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  personalName: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  face: EffectSchema.optionalKey(EffectSchema.NullOr(managerFaceSchema)),
  background: optionalReadingUnknown(EffectSchema.NullOr(managerBackgroundSchema)),
  fallbackModel: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  managerRole: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  isPrivate: EffectSchema.optionalKey(EffectSchema.Boolean),
  createdAt: countedNumber,
  turnId: EffectSchema.NullOr(EffectSchema.String),
  turnStatus: EffectSchema.NullOr(EffectSchema.String),
  cancelRequested: EffectSchema.NullOr(EffectSchema.Boolean),
  turnFailure: EffectSchema.optionalKey(EffectSchema.NullOr(agentFailureSchema)),
  queuedAt: EffectSchema.NullOr(countedNumber),
  startedAt: EffectSchema.NullOr(countedNumber),
  settledAt: EffectSchema.NullOr(countedNumber),
  waitsUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  waitsOnCap: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.Boolean)),
  waitsOnDevice: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.Boolean)),
  cancelRequestedAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  leaseUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  turnSessionEnded: EffectSchema.NullOr(EffectSchema.Boolean),
  awaitingLineAt: EffectSchema.NullOr(countedNumber),
  lastSettledAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  runtime: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  machine: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  deviceId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  deviceName: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  sandboxOpen: EffectSchema.optionalKey(EffectSchema.Boolean),
  permissionMode: EffectSchema.optionalKey(EffectSchema.String),
  credentialSource: EffectSchema.optionalKey(EffectSchema.String),
  pendingApprovals: EffectSchema.optionalKey(EffectSchema.Array(agentPendingApprovalSchema)),
  sandboxState: EffectSchema.optionalKey(EffectSchema.NullOr(agentSandboxSchema.fields.state)),
  sandboxStateAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  sandboxRunsUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  bootPhase: EffectSchema.optionalKey(
    EffectSchema.NullOr(literalsReadingUnknown(WIRE_BOOT_PHASES, BOOT_PHASE.STARTING)),
  ),
});

export const TASK_LIVE_WINDOW_MILLIS = 7 * 24 * 60 * 60 * 1000;

export function standsLive(
  plan: Pick<TaskLiveRow, "status" | "updatedAt" | "pinnedAt">,
  agentPinned: boolean,
  liveSince: number,
): boolean {
  return (
    !isTaskSettled(plan.status) ||
    plan.pinnedAt !== null ||
    agentPinned ||
    plan.updatedAt >= liveSince
  );
}

export const TASK_LIST_READ = liveRead({
  name: "tasks",
  path: HOSTED_SERVICE_PATH.LIVE_TASKS,
  params: {
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
    liveSince: LIVE_PARAM.SERVED,
  },
  mode: LIVE_MODE.DELTA,
  parts: {
    tasks: liveRows({
      row: taskLiveRowSchema,
      key: "id",
      order: [
        ["createdAt", ORDER.DESC],
        ["id", ORDER.DESC],
      ],
    }),
    agents: liveRows({
      row: agentLiveRowSchema,
      key: "id",
      order: [
        ["createdAt", ORDER.DESC],
        ["id", ORDER.DESC],
      ],
    }),
    issues: liveRows({
      row: EffectSchema.Struct({ id: EffectSchema.String }),
      key: "id",
      order: [["id", ORDER.ASC]],
      optional: true,
    }),
  },
  beside: {
    taskWorkspaces: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
    liveSince: EffectSchema.optionalKey(countedNumber),
  },
});

export type TaskListLiveAnswer = LiveReadAnswer<typeof TASK_LIST_READ>;

export const TASK_ROWS_READ = liveRead({
  name: "taskRows",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_ROWS,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
});

export const TASK_RELATIONS_READ = liveRead({
  name: "taskRelations",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_RELATIONS,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
});

export const TASK_SEARCH_LIMIT = 20;

export const TASK_SEARCH_QUERY_MAX_CHARS = 200;

export const TASK_SEARCH_READ = liveRead({
  name: SEARCH_LIVE_READ.TASK_SEARCH,
  path: HOSTED_SERVICE_PATH.LIVE_TASK_SEARCH,
  params: { query: LIVE_PARAM.TEXT, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
  search: {
    query: "query",
    maxChars: TASK_SEARCH_QUERY_MAX_CHARS,
    hits: "tasks",
    limit: TASK_SEARCH_LIMIT,
  },
});

export const SETTLED_PAGE_SIZE = 50;

export interface SettledPageCursor {
  readonly finishedAt: number;
  readonly taskId: string;
}

export const TASK_PAGE_READ = liveRead({
  name: LIVE_READ.TASK_PAGE,
  path: HOSTED_SERVICE_PATH.LIVE_TASK_PAGE,
  params: {
    workspaceId: LIVE_PARAM.TEXT,
    beforeAt: LIVE_PARAM.OPTIONAL_TEXT,
    beforeId: LIVE_PARAM.OPTIONAL_ID,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.DELTA,
  parts: {
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
});

export function settledPageCursorOf(
  plans: readonly Pick<TaskLiveRow, "id" | "completedAt" | "updatedAt">[],
): SettledPageCursor | undefined {
  if (plans.length < SETTLED_PAGE_SIZE) return undefined;
  let last: SettledPageCursor | undefined;

  for (const plan of plans) {
    const finishedAt = taskFinishedAt(plan);

    if (
      last === undefined ||
      finishedAt < last.finishedAt ||
      (finishedAt === last.finishedAt && plan.id < last.taskId)
    ) {
      last = { finishedAt, taskId: plan.id };
    }
  }

  return last;
}

export const PERSON_PAGE_TASKS = 5;

export const PERSON_PAGE_AGENTS = 50;

export const PERSON_PAGE_READ = liveRead({
  name: LIVE_READ.PERSON_PAGE,
  path: HOSTED_SERVICE_PATH.LIVE_PERSON_PAGE,
  params: {
    workspaceId: LIVE_PARAM.TEXT,
    personId: LIVE_PARAM.TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.DELTA,
  parts: {
    counts: liveRows({
      row: EffectSchema.Struct({
        personId: EffectSchema.String,
        assigned: countedNumber,
        created: countedNumber,
        agents: countedNumber,
      }),
      key: "personId",
      order: [["personId", ORDER.ASC]],
    }),
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
});

export type TaskListLiveRows = typeof TASK_LIST_READ.rows.Type;

type TaskLiveRow = typeof taskLiveRowSchema.Type;

export type AgentLiveRow = typeof agentLiveRowSchema.Type & {
  readonly pending?: true;
};

export interface GracedAgent {
  readonly row: AgentLiveRow;
  readonly pastGrace: boolean;
}

function newestFirst<Row extends { readonly id: string; readonly createdAt: number }>(
  a: Row,
  b: Row,
): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;

  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

function turnOf(row: AgentLiveRow): StatusTurn | undefined {
  return row.turnId === null || row.turnStatus === null
    ? undefined
    : { status: row.turnStatus, cancelRequested: row.cancelRequested === true };
}

function agentTurnOf(row: AgentLiveRow): AgentTurn | undefined {
  if (row.turnId === null || row.turnStatus === null || row.queuedAt === null) return undefined;

  return agentTurnView({
    id: row.turnId,
    queuedAt: row.queuedAt,
    status: row.turnStatus,
    stopAsked: row.cancelRequested === true,
    failure: row.turnFailure ?? undefined,
    waitsUntil: row.waitsUntil,
    waitsOnCap: row.waitsOnCap,
    waitsOnDevice: row.waitsOnDevice,
  });
}

function startOf(row: AgentLiveRow): StatusStart {
  return { createdAt: row.createdAt, blank: row.brief === AGENT_BRIEF.BLANK, boot: row.bootPhase };
}

function statusOf(row: AgentLiveRow, pastGrace: boolean): AgentStatus {
  return agentStatusOf(turnOf(row), startOf(row), pastGrace);
}

function runStartedAt(row: AgentLiveRow): number | undefined {
  return turnOf(row) === undefined ? row.createdAt : (row.startedAt ?? row.queuedAt ?? undefined);
}

function activityAt(row: AgentLiveRow): number {
  return Math.max(row.createdAt, row.lastSettledAt ?? row.settledAt ?? 0);
}

function pullRequestsOfRow(row: AgentLiveRow): readonly AgentPullRequest[] {
  if (row.pullRequests !== undefined) return row.pullRequests;

  return row.published === null ? [] : [row.published];
}

function markedOfRow(row: AgentLiveRow): AgentPullRequest | null {
  return agentMarkedPullRequest(pullRequestsOfRow(row)) ?? null;
}

export function pullRequestLinesOf(rows: readonly AgentLiveRow[]): readonly TaskPullRequestLine[] {
  return taskPullRequestLines(
    rows
      .filter((each) => each.archivedAt === null)
      .toSorted(newestStarted)
      .map((row) => ({ agentId: row.id, pullRequests: pullRequestsOfRow(row) })),
  );
}

type StandingAgent = Parameters<typeof standingFailures>[0][number] & { readonly held: boolean };

export interface AgentsTally {
  readonly standing: readonly StandingAgent[];
  readonly latestStart: number;
  readonly activityAt: number;
  readonly pullRequestTotal: number;
}

export interface ArchivedActivity {
  readonly latestStart: number;
  readonly activityAt: number;
}

export function agentsTallyOf(
  agents: readonly GracedAgent[],
  pullRequestTotal: number,
): AgentsTally {
  const rows = agents.map((agent) => agent.row);

  const standing = agents.flatMap(({ row, pastGrace }) =>
    row.archivedAt === null
      ? [
          {
            createdAt: row.createdAt,
            status: statusOf(row, pastGrace),
            held: turnHeld(agentTurnOf(row)),
            at: turnOf(row) === undefined ? undefined : (row.settledAt ?? undefined),
            failure: row.turnFailure ?? undefined,
          },
        ]
      : [],
  );

  return {
    standing,
    latestStart: Math.max(...rows.map((row) => row.createdAt)),
    activityAt: Math.max(...rows.map(activityAt)),
    pullRequestTotal,
  };
}

export function archivedActivityOf(rows: Iterable<AgentLiveRow>): ArchivedActivity | undefined {
  let activity: ArchivedActivity | undefined;

  for (const row of rows) {
    activity = {
      latestStart: Math.max(activity?.latestStart ?? row.createdAt, row.createdAt),
      activityAt: Math.max(activity?.activityAt ?? activityAt(row), activityAt(row)),
    };
  }

  return activity;
}

export function summaryOfTally(
  tally: AgentsTally | undefined,
  archived: ArchivedActivity | undefined,
): TaskAgentsSummary | undefined {
  if (tally === undefined && archived === undefined) return undefined;
  const standing = tally?.standing ?? [];

  const latest = (field: "latestStart" | "activityAt") =>
    Math.max(
      tally?.[field] ?? Number.NEGATIVE_INFINITY,
      archived?.[field] ?? Number.NEGATIVE_INFINITY,
    );

  return {
    total: standing.length,
    working: standing.filter(({ status, held }) => agentAtWork(status) && !held).length,
    failed: standingFailures(standing, latest("latestStart")),
    activityAt: latest("activityAt"),
    pullRequestTotal: tally?.pullRequestTotal ?? 0,
  };
}

function agentsSummaryOf(
  agents: readonly GracedAgent[],
  pullRequestTotal: number,
): TaskAgentsSummary | undefined {
  return summaryOfTally(
    agents.length === 0 ? undefined : agentsTallyOf(agents, pullRequestTotal),
    undefined,
  );
}

type Origin = { readonly origin?: TaskOrigin };

function originOf(row: TaskLiveRow): Origin {
  const actor = row.creatorActor;

  if (actor === undefined || actor === DESCRIPTION_ACTOR.DEVELOPER) return {};
  const agentId = row.creatorAgentId;

  return {
    origin: { actor, ...(agentId === undefined || agentId === null ? undefined : { agentId }) },
  };
}

function managerOf(row: TaskLiveRow): Pick<TaskSummary, "manager"> | undefined {
  const { managerAgentId, managerName, managerFace } = row;

  if (managerAgentId == null || managerName == null || managerFace == null) return undefined;

  return { manager: { agentId: managerAgentId, name: managerName, face: managerFace } };
}

function followersOf(row: TaskLiveRow): Pick<TaskSummary, "followers"> | undefined {
  const ids = row.followerIds;

  if (ids === undefined || ids === null) return undefined;
  const machines = row.followerMachines ?? [];

  return {
    followers: ids.map((userId, index) => ({
      userId,
      assignee: userId === row.assigneeId,
      machines: machines[index] === true,
    })),
  };
}

function subTaskCountOf(row: TaskLiveRow): Pick<TaskSummary, "subTasks"> | undefined {
  const total = row.subTaskCount ?? 0;

  return total === 0 ? undefined : { subTasks: { total, finished: row.finishedSubTaskCount ?? 0 } };
}

export function taskSummaryOf(
  row: TaskLiveRow,
  agents: TaskAgentsSummary | undefined,
): TaskSummary {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    repository: row.repository,
    ...(row.ownerId === NO_OWNER ? undefined : { ownerId: row.ownerId }),
    ...(row.ownerId === NO_OWNER || row.ownerName === null
      ? undefined
      : { createdBy: { userId: row.ownerId, name: row.ownerName } }),
    ...originOf(row),
    ...(row.fromMessage == null ? undefined : { fromMessage: row.fromMessage }),
    ...(row.originRun == null ? undefined : { originRun: row.originRun }),
    ...(row.pinnedAt === null ? undefined : { pinnedAt: row.pinnedAt }),
    ...(row.pinnedAt === null || row.pinPosition === null
      ? undefined
      : { pinPosition: row.pinPosition }),
    ...readMarkOf(row),
    ...(row.completedAt === undefined || row.completedAt === null
      ? undefined
      : { completedAt: row.completedAt }),
    status: row.status,
    priority: row.priority,
    ...(row.number === undefined ? undefined : { number: row.number }),
    ...(row.assigneeId === null || row.assigneeName === null
      ? undefined
      : { assignee: { userId: row.assigneeId, name: row.assigneeName } }),
    ...managerOf(row),
    ...(row.parentTaskId === undefined || row.parentTaskId === null
      ? undefined
      : { parentTaskId: row.parentTaskId }),
    ...subTaskCountOf(row),
    ...(row.mode === undefined ? undefined : { mode: row.mode }),
    ...(row.blocked === true ? { blocked: true } : undefined),
    ...(row.blockedBy === undefined ? undefined : { blockedBy: row.blockedBy }),
    ...(row.blocks === undefined ? undefined : { blocks: row.blocks }),
    ...(row.madeByRun === true ? { madeByRun: true } : undefined),
    ...followersOf(row),
    ...(agents === undefined ? undefined : { agents }),
  };
}

function archivedByOf(row: AgentLiveRow): AgentArchivedBy | undefined {
  if (row.archivedAt === null || row.archivedBy === null) return undefined;

  return archivedByView(row.archivedBy, row.archiverName ?? undefined);
}

export type ContinuedBy = NonNullable<AgentSummary["continuedBy"]>;

function continuationOf(row: AgentLiveRow, messageId: string | undefined): ContinuedBy[number] {
  return messageId === undefined
    ? { agentId: row.id, title: row.title, forked: false }
    : { agentId: row.id, title: row.title, forked: true, messageId };
}

function macOf(row: AgentLiveRow): AgentSummary["mac"] {
  const { deviceId, deviceName } = row;

  if (row.machine !== AGENT_MACHINE.DEVICE || deviceId == null || deviceName == null) {
    return undefined;
  }

  return { name: deviceName, deviceId };
}

function sandboxOf(row: AgentLiveRow): Pick<AgentSummary, "sandbox"> | undefined {
  const { sandboxState, sandboxStateAt } = row;

  if (sandboxState == null || sandboxStateAt == null) return undefined;

  return {
    sandbox: {
      state: sandboxState,
      stateAt: sandboxStateAt,
      runsUntil: row.sandboxRunsUntil ?? null,
    },
  };
}

function agentSummaryOf(
  row: AgentLiveRow,
  pastGrace: boolean,
  continuedBy: ContinuedBy | undefined,
): AgentSummary {
  const servers = (row.disabledServers ?? []).filter(agentServerNamed);

  const archivedBy = archivedByOf(row);
  const started = runStartedAt(row);
  const turn = agentTurnOf(row);
  const status = statusOf(row, pastGrace);
  const stoppable = status !== AGENT_STATUS.RUNNING || turnStoppable(turnOf(row));
  const runtime = NATIVE_AGENT_RUNTIMES.find((each) => each === row.runtime);

  const permissionMode = Object.values(AGENT_PERMISSION_MODE).find(
    (each) => each === row.permissionMode,
  );

  const credentialSource = Object.values(AGENT_CREDENTIAL_SOURCE).find(
    (each) => each === row.credentialSource,
  );

  const mac = macOf(row);
  const modelFallback = modelFallbackOf(row);
  const managerRole = Object.values(MANAGER_ROLE).find((each) => each === row.managerRole);

  const owner = agentOwnerOf({
    taskId: row.taskId,
    runId: row.runId ?? null,
    runAutomationId: row.runAutomationId ?? null,
  });

  return {
    id: row.id,
    taskId: row.taskId,
    model: row.model,
    effort: row.effort,
    ...(modelFallback === undefined ? undefined : { modelFallback }),
    ...(row.contextWindow === CONTEXT_WINDOW.STANDARD
      ? { contextWindow: CONTEXT_WINDOW.STANDARD }
      : undefined),
    ...(runtime === undefined ? undefined : { runtime }),
    title: row.title,
    ...(row.kind === AGENT_KIND.MANAGER ? { kind: AGENT_KIND.MANAGER } : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.readThrough !== undefined
      ? { readThrough: row.readThrough }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.markedUnread === true
      ? { markedUnread: true as const }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.personalName != null
      ? { personalName: row.personalName }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.face !== undefined && row.face !== null
      ? { face: row.face }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.background != null
      ? { background: row.background }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.saidAt !== undefined && row.saidAt !== null
      ? { saidAt: row.saidAt }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.notice != null ? { notice: row.notice } : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && managerRole !== undefined ? { managerRole } : undefined),
    ...(closedToSome(row) ? { isPrivate: true } : undefined),
    ...(row.machine === AGENT_MACHINE.DEVICE
      ? { machine: AGENT_MACHINE.DEVICE }
      : { sandboxVcpus: row.sandboxVcpus ?? SANDBOX_SIZE.VCPUS }),
    ...(mac === undefined ? undefined : { mac }),
    createdAt: row.createdAt,
    status,
    turnId: row.turnId,
    ...(turn === undefined ? undefined : { turn }),
    brief: row.brief,
    ...(row.archivedAt === null ? undefined : { archivedAt: row.archivedAt }),
    ...(archivedBy === undefined ? undefined : { archivedBy }),
    ...(servers.length === 0 ? undefined : { disabledServers: servers }),
    ...(row.starterName === null
      ? undefined
      : { startedBy: { userId: row.starterId, name: row.starterName } }),
    ...(row.worksFor === undefined ? undefined : { worksFor: row.worksFor }),
    ...(row.startedByAgentId == null ? undefined : { startedByAgentId: row.startedByAgentId }),
    ...(row.automationId === null ? undefined : { automationId: row.automationId }),
    ...(row.automationName === null ? undefined : { automationName: row.automationName }),
    ...(row.source == null ? undefined : { source: row.source }),
    ...(row.fromMessage == null ? undefined : { fromMessage: row.fromMessage }),
    ...(row.originRun == null ? undefined : { originRun: row.originRun }),
    ...(owner === undefined ? undefined : { owner }),
    ...(row.startedFrom === null ? undefined : { from: row.startedFrom }),
    ...(continuedBy === undefined ? undefined : { continuedBy }),
    ...(started === undefined ? undefined : { runStartedAt: started }),
    ...(stoppable ? undefined : { stoppable: false }),
    ...(row.pending === undefined ? undefined : { pending: row.pending }),
    ...(row.sandboxOpen === undefined ? undefined : { sandboxOpen: row.sandboxOpen }),
    ...sandboxOf(row),
    ...(permissionMode === undefined || permissionMode === AGENT_PERMISSION_MODE.FULL_ACCESS
      ? undefined
      : { permissionMode }),
    ...(credentialSource === undefined || credentialSource === AGENT_CREDENTIAL_SOURCE.OWNER
      ? undefined
      : { credentialSource }),
    ...(row.pendingApprovals === undefined || row.pendingApprovals.length === 0
      ? undefined
      : { pendingApprovals: row.pendingApprovals }),
  };
}

export function listedAgentOf(
  row: AgentLiveRow,
  pastGrace: boolean,
  continuedBy: ContinuedBy | undefined,
): ListedAgent {
  const { startedAt, settledAt } =
    turnOf(row) === undefined ? { startedAt: null, settledAt: null } : row;

  return {
    ...agentSummaryOf(row, pastGrace, continuedBy),
    ...(row.readThrough === undefined ? undefined : { readThrough: row.readThrough }),
    ...(row.markedUnread === true ? { markedUnread: true as const } : undefined),
    workspaceId: row.workspaceId,
    repository: row.repository,
    ...(row.repositories === undefined ? undefined : { repositories: row.repositories }),
    ...(row.cwd == null ? undefined : { cwd: row.cwd }),
    ...(startedAt === null ? undefined : { turnStartedAt: startedAt }),
    ...(settledAt === null ? undefined : { settledAt }),
    ...(row.milestones === undefined || row.milestones.length === 0
      ? undefined
      : { milestones: row.milestones }),
  };
}

function firstStarted(a: AgentLiveRow, b: AgentLiveRow): number {
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function agentGraceEnd(row: TaskListLiveRows["agents"][number]): number | undefined {
  return startingGraceEnd(turnOf(row), startOf(row));
}

function gracedAt(row: AgentLiveRow, now: number): GracedAgent {
  const end = agentGraceEnd(row);

  return { row, pastGrace: end !== undefined && now >= end };
}

export function agentPinOf(row: AgentLiveRow): TaskAgentPin | undefined {
  const { taskId, pinnedAt, pinPosition } = row;

  if (pinnedAt === null || row.archivedAt !== null) return undefined;
  const at = { agentId: row.id, taskId, pinnedAt };

  return pinPosition === null ? at : { ...at, pinPosition };
}

export function agentPullRequestOf(row: AgentLiveRow): ListedPullRequest | undefined {
  const marked = markedOfRow(row);
  const { taskId } = row;

  return marked === null || taskId === null
    ? undefined
    : { agentId: row.id, taskId, pullRequest: marked };
}

type ContinuedByOf = (agentId: string) => ContinuedBy | undefined;

export function continuedByOf(rows: readonly AgentLiveRow[]): ContinuedBy {
  return rows.map((row) => continuationOf(row, row.startedFrom?.messageId));
}

function continuedByAt(rows: TaskListLiveRows): ContinuedByOf {
  const startedFrom = new Map<string, AgentLiveRow[]>();

  for (const row of rows.agents.toSorted(firstStarted)) {
    const source = row.startedFrom?.agentId;

    if (source === undefined) continue;
    const from = startedFrom.get(source);

    if (from === undefined) startedFrom.set(source, [row]);
    else from.push(row);
  }

  const continued = new Map(
    [...startedFrom].map(([source, from]) => [source, continuedByOf(from)]),
  );

  return (agentId) => continued.get(agentId);
}

export function taskAgentsOfLiveRows(rows: TaskListLiveRows, now: number): readonly ListedAgent[] {
  const continuedOf = continuedByAt(rows);

  return rows.agents
    .toSorted(firstStarted)
    .map((row) => listedAgentOf(row, gracedAt(row, now).pastGrace, continuedOf(row.id)));
}

function agentsByTask(rows: TaskListLiveRows): ReadonlyMap<string, readonly AgentLiveRow[]> {
  const byTask = new Map<string, AgentLiveRow[]>();

  for (const row of rows.agents) {
    const { taskId } = row;

    if (taskId === null) continue;
    const group = byTask.get(taskId);

    if (group === undefined) byTask.set(taskId, [row]);
    else group.push(row);
  }

  return byTask;
}

function taskPullRequestsOf(rows: TaskListLiveRows): readonly TaskPullRequests[] {
  return [...agentsByTask(rows)].flatMap(([taskId, agents]) => {
    const pullRequests = pullRequestLinesOf(agents);

    return pullRequests.length === 0 ? [] : [{ taskId, pullRequests }];
  });
}

export function taskListOf(rows: TaskListLiveRows, now: number): TaskListAnswer {
  const lines = new Map(
    taskPullRequestsOf(rows).map(({ taskId, pullRequests }) => [taskId, pullRequests]),
  );

  const byTask = new Map<string, GracedAgent[]>();

  for (const row of rows.agents) {
    const { taskId } = row;

    if (taskId === null) continue;
    const graced = gracedAt(row, now);
    const group = byTask.get(taskId);

    if (group === undefined) byTask.set(taskId, [graced]);
    else group.push(graced);
  }

  return {
    tasks: rows.tasks.toSorted(newestFirst).map((row) => {
      const agents = byTask.get(row.id);
      const pullRequestTotal = lines.get(row.id)?.length ?? 0;

      return taskSummaryOf(
        row,
        agents === undefined ? undefined : agentsSummaryOf(agents, pullRequestTotal),
      );
    }),
  };
}

function agentLineOf(row: AgentLiveRow, now: number): TaskAgentLine {
  const status = statusOf(row, gracedAt(row, now).pastGrace);

  const at = agentAtWork(status)
    ? runStartedAt(row)
    : turnOf(row) === undefined
      ? undefined
      : (row.settledAt ?? undefined);

  return {
    id: row.id,
    title: row.title,
    model: row.model,
    effort: row.effort,
    status,
    ...(at === undefined ? undefined : { at }),
    ...(row.starterName === null
      ? undefined
      : { startedBy: { userId: row.starterId, name: row.starterName } }),
    ...(row.automationId === null ? undefined : { automationId: row.automationId }),
  };
}

function releasedLinesOf(
  rows: readonly AgentLiveRow[],
  now: number,
): Pick<NonNullable<HeldTaskSummary["agents"]>, "agents" | "pullRequests"> {
  const lines = rows
    .filter((row) => row.archivedAt === null)
    .toSorted(newestStarted)
    .map((row) => agentLineOf(row, now));

  const working = lines.filter(({ status }) => agentAtWork(status));
  const resting = lines.filter(({ status }) => !agentAtWork(status));

  return {
    agents: [...working, ...resting].slice(0, RELEASED_CLIENT_TASK_LINES),
    pullRequests: pullRequestLinesOf(rows).slice(0, RELEASED_CLIENT_TASK_LINES),
  };
}

export function heldTaskListOf(
  rows: TaskListLiveRows,
  now: number,
  runsOn: ReadonlyMap<string, TaskRunsOn>,
): HeldTaskListAnswer {
  const byTask = agentsByTask(rows);

  return {
    tasks: taskListOf(rows, now).tasks.map(
      ({
        agents,
        subTasks: _subTasks,
        followers: _followers,
        fromMessage: _from,
        originRun: _run,
        ...task
      }) => {
        const place = runsOn.get(task.id);

        return {
          ...task,
          ...(place === undefined ? undefined : { runsOn: place }),
          ...(agents === undefined
            ? undefined
            : { agents: { ...agents, ...releasedLinesOf(byTask.get(task.id) ?? [], now) } }),
        };
      },
    ),
  };
}
