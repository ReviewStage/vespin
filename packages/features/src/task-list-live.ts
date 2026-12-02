import {
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
  readingUnknownAs,
} from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { AGENT_PERMISSION_MODE, agentPendingApprovalSchema } from "./agent-approval-wire.js";
import { BOOT_PHASE, WIRE_BOOT_PHASES } from "./agent-boot.js";
import { agentSandboxSchema } from "./agent-sandbox-wire.js";
import {
  agentStatusOf,
  type StatusStart,
  type StatusTurn,
  startingGraceEnd,
  turnStoppable,
} from "./agent-status.js";
import {
  AGENT_BRIEF,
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
  agentOwnerOf,
  agentPullRequestSchema,
  agentSourceSchema,
  agentSummarySchema,
  CONTEXT_WINDOW,
  type ListedAgent,
  MANAGER_ROLE,
  NATIVE_AGENT_RUNTIMES,
  PULL_REQUEST_STATE,
  pullRequestAuthorOf,
  turnStatusOfWord,
} from "./agent-wire.js";
import { integrationConnectionOf } from "./integration-wire.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { managerFaceSchema } from "./manager-face.js";
import { readMarkOf } from "./read-mark.js";
import { SANDBOX_SIZE } from "./sandbox-size.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber } from "./service-wire.js";
import { agentMarkedPullRequest, standingFailures } from "./task-agents-model.js";
import {
  DESCRIPTION_ACTOR,
  isTaskSettled,
  type ListedPullRequest,
  type TaskAgentPin,
  type TaskAgentsSummary,
  type TaskListAnswer,
  type TaskOrigin,
  type TaskPullRequestLine,
  type TaskPullRequests,
  type TaskSummary,
  taskPriorityReadSchema,
  taskStatusReadSchema,
  taskSummarySchema,
} from "./task-wire.js";

/**
 * task-list-live.ts -- the plan list followed over Neon Realtime: the sealed statements the service answers, the rows they deliver, and the list as the held read answers it, built from them at an instant.
 *
 * The plan list is two statements: the plans the account reaches, each with
 * its reader's own pin and its owner's name, and every agent of those plans,
 * archived ones among them, each with its newest turn, whether a line of the developer's
 * awaits its turn, what it last published, and the names of the members it
 * names. A third, the issues those plans linked (`issues`), answers no rows
 * now that a plan links none, and stands because a released desktop
 * requires it. Everything the held read derives from them is derived here,
 * from the rows and whether each agent's starting grace has ended
 * (`GracedAgent`), the one fact of an agent's status the clock alone moves
 * (`agent-status.ts`), which a reader following the rows holds as data
 * beside them and writes at each agent's `agentGraceEnd`, so nothing here
 * reads a clock. Each value is built from one row, or one plan's agents, so
 * a reader that draws the list again and again (the host's live queries,
 * `task-list-tasks.ts`) builds again only what a row that moved, or a grace
 * that ended, reaches. Realtime keeps no order, so the list is ordered here
 * as the held read orders it.
 */

const plan = taskSummarySchema.fields;

/**
 * The owner a task whose owner's account is gone is sent with: no account,
 * since a released desktop decodes a row whose owner is null as no list at
 * all. It goes, the owner sent as null, once the oldest supported desktop
 * reads one.
 */
export const NO_TASK_OWNER = "";

/** One plan as its row delivers it: the reader's own pin and the owner's name beside it, null where none stands. */
const taskLiveRowSchema = EffectSchema.Struct({
  id: plan.id,
  /** Always null, since no plan is archived any more; carried for a desktop from before #4541, which decodes a row without it as no row. */
  archivedAt: EffectSchema.optionalKey(EffectSchema.Null),
  workspaceId: plan.workspaceId,
  name: plan.name,
  repository: plan.repository,
  ownerId: EffectSchema.String,
  ownerName: EffectSchema.NullOr(EffectSchema.String),
  assigneeId: EffectSchema.NullOr(EffectSchema.String),
  assigneeName: EffectSchema.NullOr(EffectSchema.String),
  /**
   * The Manager the task is under, its name, its title or else its model's
   * id, and its face; null for a task under none and once the Manager's row
   * is gone, and absent from a service before tasks had Managers.
   */
  managerAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  managerName: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  managerFace: EffectSchema.optionalKey(EffectSchema.NullOr(managerFaceSchema)),
  pinnedAt: EffectSchema.NullOr(countedNumber),
  pinPosition: EffectSchema.NullOr(EffectSchema.String),
  /** The reader's read mark (`read-mark.ts`); absent from a service before read marks were kept. */
  readThrough: EffectSchema.optionalKey(countedNumber),
  markedUnread: EffectSchema.optionalKey(EffectSchema.Boolean),
  /** Absent from a service before it kept when a task was finished. */
  completedAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  createdAt: countedNumber,
  updatedAt: countedNumber,
  status: taskStatusReadSchema,
  priority: taskPriorityReadSchema,
  /** The task's number in its workspace, from 1, as the list says it; absent from a row the host draws for a task it started before the service numbered it. */
  number: EffectSchema.optionalKey(EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1))),
  /** Who made the task for its owner (`DESCRIPTION_ACTOR`); absent from a service before it was sent, read as made by hand. */
  creatorActor: EffectSchema.optionalKey(
    literalsReadingUnknown(
      [DESCRIPTION_ACTOR.DEVELOPER, DESCRIPTION_ACTOR.AGENT],
      DESCRIPTION_ACTOR.DEVELOPER,
    ),
  ),
  /** The coding agent that made the task; null for any other maker and once its row is gone. */
  creatorAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  /** The task this one is a child of; null for a task at the top. Absent from a service before child tasks. */
  parentTaskId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  /**
   * How many tasks the reader reaches are this one's direct children, and
   * how many of those are finished (done or canceled), counted by the
   * service over every task rather than those the list holds; absent from a
   * service before it counted them.
   */
  subTaskCount: EffectSchema.optionalKey(EffectSchema.Int),
  finishedSubTaskCount: EffectSchema.optionalKey(EffectSchema.Int),
  /** How the task is worked; absent from a service before modes. */
  mode: plan.mode,
  /** Whether it waits on an open task the reader reaches; absent from a service before blocks. */
  blocked: EffectSchema.optionalKey(EffectSchema.Boolean),
  /** The tasks it waits on and that wait on it, each one the reader reaches, the earliest added first; absent from a service before they were carried. */
  blockedBy: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  blocks: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  /** Whether an automation's run made it for itself alone; absent from a service before it. */
  madeByRun: EffectSchema.optionalKey(EffectSchema.Boolean),
  /**
   * The followers' account ids, the earliest to follow first, and each one's
   * machines switch in the same order; null from a service that gated them
   * on the Following experiment while it was off, and absent from a service
   * before it.
   */
  followerIds: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Array(EffectSchema.String)),
  ),
  followerMachines: EffectSchema.optionalKey(
    EffectSchema.NullOr(EffectSchema.Array(EffectSchema.Boolean)),
  ),
});

/** Who archived an agent as its row holds it. */
const archiveLiveSchema = EffectSchema.Struct({
  by: itemKind(agentArchiverSchema),
  userId: EffectSchema.String,
  agentId: EffectSchema.optionalKey(EffectSchema.String),
  agentName: EffectSchema.optionalKey(EffectSchema.String),
  reason: EffectSchema.optionalKey(EffectSchema.String),
  withTask: EffectSchema.optionalKey(EffectSchema.Boolean),
});

/** One agent as its row delivers it: its own columns, its newest turn's, and what stands beside it, null where none does. */
const agentLiveRowSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
  workspaceId: EffectSchema.String,
  model: EffectSchema.String,
  effort: EffectSchema.String,
  contextWindow: EffectSchema.NullOr(EffectSchema.String),
  title: EffectSchema.NullOr(EffectSchema.String),
  /** What kind of agent it is (`AGENT_KIND`), a word this build does not know read as a coder; absent from a statement before it was carried. */
  kind: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(AGENT_KIND), AGENT_KIND.CODER),
  ),
  /** Whether the agent was handed a prompt rather than its description. */
  /** What the agent was handed as its first message: the description, the developer's prompt, or nothing, for one started blank. */
  brief: literalsReadingUnknown(Object.values(AGENT_BRIEF), AGENT_BRIEF.PROMPT),
  /** The repository the agent works in; null for one that works in none. */
  repository: EffectSchema.NullOr(EffectSchema.String),
  /** The vCPUs its sandbox opens with, its workspace's size (`sandbox-size.ts`); absent from a statement before it was carried. */
  sandboxVcpus: EffectSchema.optionalKey(countedNumber),
  starterId: EffectSchema.String,
  starterName: EffectSchema.NullOr(EffectSchema.String),
  /** The coding agent that started this one; null where none did, and absent from a statement before it was carried. */
  startedByAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  automationId: EffectSchema.NullOr(EffectSchema.String),
  automationName: EffectSchema.NullOr(EffectSchema.String),
  /** The run the agent belongs to, and the automation that run belongs to; null where it belongs to none, and absent from a statement before they were carried. */
  runId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  runAutomationId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  archivedAt: EffectSchema.NullOr(countedNumber),
  /** Who archived the agent; an archiver this build does not know reads as null, an archive whose banner names no one. */
  archivedBy: readingUnknownAs(EffectSchema.NullOr(archiveLiveSchema), null),
  archiverName: EffectSchema.NullOr(EffectSchema.String),
  disabledServers: EffectSchema.NullOr(EffectSchema.Array(EffectSchema.String)),
  published: EffectSchema.NullOr(agentPullRequestSchema),
  /** Every pull request the agent opened, newest first; absent from a statement before they were carried, which `published` alone stands for. */
  pullRequests: EffectSchema.optionalKey(EffectSchema.Array(agentPullRequestSchema)),
  /** The agent this one continues or forks, as its summary's `from` says it. */
  startedFrom: EffectSchema.NullOr(agentSummarySchema.fields.from.schema),
  /** What outside the app the agent was started from, as its summary's `source` says it; absent from a statement before it was carried, and where it is a source this build does not know. */
  source: optionalReadingUnknown(EffectSchema.NullOr(agentSourceSchema)),
  pinnedAt: EffectSchema.NullOr(countedNumber),
  pinPosition: EffectSchema.NullOr(EffectSchema.String),
  /** The reader's read mark (`read-mark.ts`): their look at the agent (a Manager's chat, or a coder marked read), else its start; absent from a service before read marks were kept. */
  readThrough: EffectSchema.optionalKey(countedNumber),
  markedUnread: EffectSchema.optionalKey(EffectSchema.Boolean),
  /** When a Manager last sent its chat a message (`send_to_user`); null before its first and for a coder, and absent from a statement before it was carried. */
  saidAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  /** A Manager's face (`@repo/features/manager-face`); null for a coder, and absent from a statement before it was carried. */
  face: EffectSchema.optionalKey(EffectSchema.NullOr(managerFaceSchema)),
  /** The part a Manager plays for one member (`MANAGER_ROLE`); null for a shared Manager and a coder, and absent from a statement before it was carried, and where it is a role this build does not know. */
  managerRole: optionalReadingUnknown(
    EffectSchema.NullOr(EffectSchema.Literals(Object.values(MANAGER_ROLE))),
  ),
  createdAt: countedNumber,
  turnId: EffectSchema.NullOr(EffectSchema.String),
  turnStatus: EffectSchema.NullOr(EffectSchema.String),
  cancelRequested: EffectSchema.NullOr(EffectSchema.Boolean),
  /** Why the newest turn failed, in the wire's word; null where it did not fail or no turn stands, and absent from a statement before it was carried. */
  turnFailure: EffectSchema.optionalKey(EffectSchema.NullOr(agentFailureSchema)),
  queuedAt: EffectSchema.NullOr(countedNumber),
  startedAt: EffectSchema.NullOr(countedNumber),
  settledAt: EffectSchema.NullOr(countedNumber),
  /** When the usage limit the newest turn is held open for resets; null where it waits on none, and absent from a statement before it was carried. */
  waitsUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  // Note that the four columns below are read by the status rule of a desktop released before
  // the turn record, and by nothing of this build: carried until the next desktop release is the
  // oldest in use, then dropped with the service's statement. `awaitingLineAt` is always null.
  cancelRequestedAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  leaseUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  turnSessionEnded: EffectSchema.NullOr(EffectSchema.Boolean),
  awaitingLineAt: EffectSchema.NullOr(countedNumber),
  /** When the newest turn to end ended, the newest turn's own end being null while it runs; absent from a statement before it was carried. */
  lastSettledAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  /** The harness the agent's conversation runs on, as it was started; absent from a statement before it was carried, as is each below. */
  runtime: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  /** Where the agent's runner lives (`AGENT_MACHINE`). */
  machine: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  /** The Mac a local agent runs on, by its id and its name; null for an agent in a sandbox, or whose Mac is gone. */
  deviceId: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  deviceName: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.String)),
  /** Whether the agent's conversation records its sandbox's session; absent from a statement before it was carried. */
  sandboxOpen: EffectSchema.optionalKey(EffectSchema.Boolean),
  /** How the agent's tool calls are answered (`AGENT_PERMISSION_MODE`); absent from a statement before it was carried, which ran every agent on full access. */
  permissionMode: EffectSchema.optionalKey(EffectSchema.String),
  /** The tool calls the agent's runner holds for a member's answer, the oldest first; absent from a statement before they were carried. */
  pendingApprovals: EffectSchema.optionalKey(EffectSchema.Array(agentPendingApprovalSchema)),
  /**
   * Where the agent's sandbox stands as the service last recorded it
   * (`agent-sandbox-wire.ts`): its state, when that last moved, and when it
   * stops unless touched; null for an agent whose sandbox no open recorded,
   * a Mac's among them, and absent from a statement before they were carried.
   */
  sandboxState: EffectSchema.optionalKey(EffectSchema.NullOr(agentSandboxSchema.fields.state)),
  sandboxStateAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  sandboxRunsUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  /** Where the agent's first launch stands while its boot record does (`agent-boot.ts`), which its status reads before its first turn; null for every other agent, and absent from a statement before it was carried. A phase this build does not know reads as starting, a boot still under way. */
  bootPhase: EffectSchema.optionalKey(
    EffectSchema.NullOr(literalsReadingUnknown(WIRE_BOOT_PHASES, BOOT_PHASE.STARTING)),
  ),
  /** Whether that first launch waits on its workspace's drive being built, its phase said as starting meanwhile; null for every other agent, and absent from a statement before it was carried. */
  building: EffectSchema.optionalKey(EffectSchema.NullOr(EffectSchema.Literal(true))),
});

/**
 * How long a Done or Canceled task stays in the account's live list after
 * it was last touched: thirty days, the Tasks page's Past month, so its
 * Past week and Past month windows draw from the live list alone and only
 * All pages older tasks from the service (`TASKS_SETTLED_PAGE`).
 */
export const TASK_LIVE_WINDOW_MILLIS = 30 * 24 * 60 * 60 * 1000;

/**
 * Whether a task stands in the account's live list as of `liveSince`, the
 * instant the service bound its window from (`TASK_LIVE_WINDOW_MILLIS`):
 * every one under way, every one the account pinned or pinned an agent of,
 * and a Done or Canceled one touched at or after it. The service narrows
 * the list to these by the same rule; a task that only ages out logs
 * nothing, so the reader lets it go itself by this, at the `liveSince` the
 * service answered, so the two never disagree at the window's edge.
 */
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

/**
 * The plan list as one live read declares it, by the account (`tasks`): its
 * plans and its agents, each by id, newest started first as the held read
 * orders them, and the issues plans linked, which answer no rows and stand
 * for a released desktop that follows them, and which this build keeps
 * none of; beside them, the workspaces holding any task it reaches. It holds
 * the live tasks alone (`standsLive`), as of the instant the service binds
 * (`liveSince`), and their agents. Every agent on no task the account sees
 * stands beside them, unarchived or archived since `liveSince`. Past a sync id it answers what moved alone (`LIVE_MODE.DELTA`).
 * The service answers `unavailable` where its deployment's Realtime is
 * misconfigured.
 */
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
    /**
     * The workspaces in which the account reaches any task, whatever the
     * list holds of them: whether it has ever had a task there, which the
     * first-run welcome and a workspace's "No tasks yet." read. Absent from a
     * service before it was answered.
     */
    taskWorkspaces: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
    /**
     * The instant, as epoch milliseconds, a settled task must have been
     * touched at or after to stand in the list (`standsLive`), as the
     * service bound it for this answer. Absent from a service before the
     * list was narrowed, which held every task.
     */
    liveSince: EffectSchema.optionalKey(countedNumber),
  },
});

export type TaskListLiveAnswer = LiveReadAnswer<typeof TASK_LIST_READ>;

/**
 * One task outside the list a window holds, by the task or the agent `id`
 * names, read once rather than followed: the task as the list's plans
 * answer it, and every agent of it as the list's agents do, or the agent
 * alone where it stands on no task. The rows are the list's own, read on
 * the same rule of who may read them, so a task or an agent the account
 * does not reach answers no rows.
 */
export const TASK_ROWS_READ = liveRead({
  name: "taskRows",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_ROWS,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
});

/**
 * The tasks related to the task `id` names, read once rather than followed,
 * for a window drawing its relations past the list it holds: every sub-task
 * of it, its parent, and the tasks it waits on and holds up, as the list's
 * plans answer them, with every agent of them as the list's agents do. The
 * rows are the list's own, read on the same rule of who may read them, so a
 * task the account does not reach answers no rows.
 */
export const TASK_RELATIONS_READ = liveRead({
  name: "taskRelations",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_RELATIONS,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
});

/** The most tasks one search answers, the latest changed first, so a query of one letter reads no account whole. */
export const TASK_SEARCH_LIMIT = 20;

/**
 * The tasks a search's `query` finds, read once rather than followed, for
 * a window searching tasks the list may not hold: each task whose name holds
 * every word of the query, whatever its case, or whose number or key
 * (`ACME-42`) the query is, the latest changed first and at most
 * `TASK_SEARCH_LIMIT`, as the list's plans answer them, with every agent of
 * them as the list's agents do. The rows are the list's own, read on the same
 * rule of who may read them, so a task the account does not reach is never
 * found.
 */
export const TASK_SEARCH_READ = liveRead({
  name: "taskSearch",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_SEARCH,
  params: { query: LIVE_PARAM.TEXT, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
});

/** How many settled tasks one page of `TASK_PAGE_READ` answers at most. */
export const SETTLED_PAGE_SIZE = 50;

/**
 * Where a page of settled tasks ends, which the next page reads past: the
 * instant the page's last task was finished, in whole milliseconds, and its
 * id, which breaks a tie between tasks finished at one instant.
 */
export interface SettledPageCursor {
  readonly finishedAt: number;
  readonly taskId: string;
}

/**
 * One page of a workspace's settled tasks, Done and Canceled, read once
 * rather than followed, for a list that shows finished work past what the
 * list a window holds: the newest finished first, as the Tasks page's
 * completed window measures them (`completedAt`, else the last save), each
 * with every agent of it, as the list's plans and agents answer them and on
 * their rule of who may read them. A page names the cursor it reads past
 * (`beforeAt`, `beforeId`), the first page none, and holds at most
 * `SETTLED_PAGE_SIZE` tasks; one with fewer is the last.
 */
export const TASK_PAGE_READ = liveRead({
  name: "taskPage",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_PAGE,
  params: {
    workspaceId: LIVE_PARAM.TEXT,
    beforeAt: LIVE_PARAM.OPTIONAL_TEXT,
    beforeId: LIVE_PARAM.OPTIONAL_ID,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    tasks: TASK_LIST_READ.parts.tasks,
    agents: TASK_LIST_READ.parts.agents,
  },
});

/**
 * The cursor the page after `plans` reads past: its last task's, as the
 * service orders them; none where the page was the last, holding fewer than
 * a page's tasks.
 */
export function settledPageCursorOf(
  plans: readonly Pick<TaskLiveRow, "id" | "completedAt" | "updatedAt">[],
): SettledPageCursor | undefined {
  if (plans.length < SETTLED_PAGE_SIZE) return undefined;
  let last: SettledPageCursor | undefined;

  for (const plan of plans) {
    const finishedAt = plan.completedAt ?? plan.updatedAt;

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

/** How many of a person's tasks one page of `PERSON_PAGE_READ` answers of each section, Assigned and Created, the newest first. */
export const PERSON_PAGE_TASKS = 5;

/** How many of a person's agents one page of `PERSON_PAGE_READ` answers the tasks of, the newest started first. */
export const PERSON_PAGE_AGENTS = 50;

/**
 * A person's tasks and agents in a workspace, read once rather than
 * followed, for their page, which lists what of theirs the window holds
 * and, past it, what only the service does: how many tasks are assigned
 * to them, how many more they created that are assigned to someone else
 * or no one, and how many agents they started on a task, none archived
 * (`counts`, one row), each as the reader may read them; and a page of
 * rows, the newest `PERSON_PAGE_TASKS` of each section by their last save
 * and the tasks of their newest `PERSON_PAGE_AGENTS` agents, each with
 * every agent of it, as the list's plans and agents answer them and on
 * their rule of who may read them. A person the reader shares no task
 * with is counted as having none.
 */
export const PERSON_PAGE_READ = liveRead({
  name: "personPage",
  path: HOSTED_SERVICE_PATH.LIVE_PERSON_PAGE,
  params: {
    workspaceId: LIVE_PARAM.TEXT,
    personId: LIVE_PARAM.TEXT,
    [LIVE_USER_QUERY]: LIVE_PARAM.USER,
  },
  mode: LIVE_MODE.SNAPSHOT,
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

/** The plan list's rows as Realtime delivers them, decoded at the boundary before anything reads them. */
export type TaskListLiveRows = typeof TASK_LIST_READ.rows.Type;

type TaskLiveRow = typeof taskLiveRowSchema.Type;

type AgentLiveRow = typeof agentLiveRowSchema.Type;

/**
 * An agent's row with whether its starting grace has ended: the one fact of
 * an agent's status its row does not say, held beside the rows by their
 * reader. An agent whose reader holds no end reads as still inside its grace.
 */
export interface GracedAgent {
  readonly row: AgentLiveRow;
  readonly pastGrace: boolean;
}

/** The statuses under which an agent is at work. */
const WORKING_STATUSES: ReadonlySet<AgentStatus> = new Set([
  AGENT_STATUS.STARTING,
  AGENT_STATUS.RUNNING,
]);

/** The order a plan's pull requests stand in: those still to act on first, then merged, then closed. */
const PULL_REQUEST_RANK = {
  [PULL_REQUEST_STATE.OPEN]: 0,
  [PULL_REQUEST_STATE.DRAFT]: 0,
  [PULL_REQUEST_STATE.MERGED]: 1,
  [PULL_REQUEST_STATE.CLOSED]: 2,
} as const satisfies Record<TaskPullRequestLine["state"], number>;

/** Newest started first, and by id among those started at one instant, as the held read orders plans. */
function newestFirst<Row extends { readonly id: string; readonly createdAt: number }>(
  a: Row,
  b: Row,
): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;

  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** The newest turn as the status rule reads it; none where the agent has none. */
function turnOf(row: AgentLiveRow): StatusTurn | undefined {
  return row.turnId === null || row.turnStatus === null
    ? undefined
    : { status: row.turnStatus, cancelRequested: row.cancelRequested === true };
}

/** The newest turn as the agent's summary carries it (`AgentSummary`'s `turn`); none before the first. */
function agentTurnOf(row: AgentLiveRow): AgentTurn | undefined {
  if (row.turnId === null || row.turnStatus === null || row.queuedAt === null) return undefined;
  const failure = row.turnFailure ?? undefined;

  return {
    id: row.turnId,
    queuedAt: row.queuedAt,
    status: turnStatusOfWord(row.turnStatus),
    ...(row.cancelRequested === true ? { stopAsked: true } : undefined),
    ...(failure === undefined ? undefined : { failure }),
    ...(row.waitsUntil == null ? undefined : { waitsUntil: row.waitsUntil }),
  };
}

/** The agent's Start as the status rule reads it: when, whether it was started blank, and where its boot stands. */
function startOf(row: AgentLiveRow): StatusStart {
  return { createdAt: row.createdAt, blank: row.brief === AGENT_BRIEF.BLANK, boot: row.bootPhase };
}

/** Where the agent stands, from its row and whether its starting grace has ended. */
function statusOf(row: AgentLiveRow, pastGrace: boolean): AgentStatus {
  return agentStatusOf(turnOf(row), startOf(row), pastGrace);
}

/** When the run the status is read from began: the newest turn's start, or its queueing before a runner took it, and the agent's own before any turn. */
function runStartedAt(row: AgentLiveRow): number | undefined {
  return turnOf(row) === undefined ? row.createdAt : (row.startedAt ?? row.queuedAt ?? undefined);
}

/** When the agent last did something settled, as the service's `agentActivityAt` reads it: its start, or its newest turn to end's end, whichever is later; a turn's start is none. A statement from before that end was carried names the newest turn's own. */
function activityAt(row: AgentLiveRow): number {
  return Math.max(row.createdAt, row.lastSettledAt ?? row.settledAt ?? 0);
}

/** Newest started first, and the first started among those of one instant, as the held read sums a plan's agents. */
function newestStarted(a: AgentLiveRow, b: AgentLiveRow): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Every pull request the agent's row carries, newest first, or its one `published` from a statement before they were carried. */
function pullRequestsOfRow(row: AgentLiveRow): readonly AgentPullRequest[] {
  if (row.pullRequests !== undefined) return row.pullRequests;

  return row.published === null ? [] : [row.published];
}

/** The one pull request the agent's row names (`agentMarkedPullRequest`); null where it opened none. */
function markedOfRow(row: AgentLiveRow): AgentPullRequest | null {
  return agentMarkedPullRequest(pullRequestsOfRow(row)) ?? null;
}

/**
 * Every pull request a plan's agents opened, the archived agents' left out,
 * each once by its page: those still open first, the newest agent's first
 * within a rank, every one of them.
 */
export function pullRequestLinesOf(rows: readonly AgentLiveRow[]): readonly TaskPullRequestLine[] {
  const pullRequests = new Map<string, TaskPullRequestLine>();

  for (const row of rows.filter((each) => each.archivedAt === null).toSorted(newestStarted)) {
    for (const published of pullRequestsOfRow(row)) {
      if (pullRequests.has(published.url)) continue;
      const { number, title, state, checks, additions, deletions, url } = published;
      pullRequests.set(url, {
        number,
        title,
        state,
        checks,
        additions,
        deletions,
        url,
        agentId: row.id,
        ...(published.queued === true ? { queued: true } : undefined),
        ...pullRequestAuthorOf(published),
      });
    }
  }

  return [...pullRequests.values()].toSorted(
    (a, b) => PULL_REQUEST_RANK[a.state] - PULL_REQUEST_RANK[b.state],
  );
}

/** One unarchived agent of a plan as its summary counts it (`standingFailures`). */
type StandingAgent = Parameters<typeof standingFailures>[0][number];

/**
 * One plan's agents as its summary counts them, before the archived agents
 * a reader holds apart from them are added (`summaryOfTally`): the
 * unarchived as the counts read each, and the latest start and the latest
 * settled activity of all of them, archived or not. Small, so a live query
 * can derive it for a plan and the summary be drawn outside the query.
 */
export interface AgentsTally {
  readonly standing: readonly StandingAgent[];
  readonly latestStart: number;
  readonly activityAt: number;
  readonly pullRequestTotal: number;
}

/**
 * What a plan's archived agents add to its summary where a reader holds
 * them apart from its other agents: the latest settled activity among them
 * and the latest start, the two facts of an archived agent a summary reads.
 */
export interface ArchivedActivity {
  readonly latestStart: number;
  readonly activityAt: number;
}

/** One plan's agents, at least one, tallied as its summary counts them (`AgentsTally`), with the `pullRequestTotal` they opened. */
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

/** What the archived agents `rows` of one plan add to its summary; none where it has none. */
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

/**
 * One plan's agents counted as the held read counts them (`agentsSummaryOf`),
 * from those `tally` tallied and the archived ones held apart from them,
 * which `archived` says; none where the plan has no agent.
 */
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
    working: standing.filter(({ status }) => WORKING_STATUSES.has(status)).length,
    failed: standingFailures(standing, latest("latestStart")),
    activityAt: latest("activityAt"),
    pullRequestTotal: tally?.pullRequestTotal ?? 0,
  };
}

/**
 * One plan's agents counted, in any order, as the held read counts them: the
 * archived left out, how many are at work and how many failed with no agent
 * started since (`standingFailures`), how many pull requests they opened
 * (`pullRequestTotal`, its lines' count, `pullRequestLinesOf`), and the
 * latest settled activity of every agent, archived or not. The agents and
 * pull requests themselves are the list's `taskAgents` and
 * `taskPullRequests`.
 */
export function agentsSummaryOf(
  agents: readonly GracedAgent[],
  pullRequestTotal: number,
): TaskAgentsSummary | undefined {
  return summaryOfTally(
    agents.length === 0 ? undefined : agentsTallyOf(agents, pullRequestTotal),
    undefined,
  );
}

type Origin = { readonly origin?: TaskOrigin };

/** Who made a task for its owner, as the summary names them: nothing for a task made by hand. */
function originOf(row: TaskLiveRow): Origin {
  const actor = row.creatorActor;

  if (actor === undefined || actor === DESCRIPTION_ACTOR.DEVELOPER) return {};
  const agentId = row.creatorAgentId;

  return {
    origin: { actor, ...(agentId === undefined || agentId === null ? undefined : { agentId }) },
  };
}

/** The Manager the task is under as its row names it; none for a task under none, once its row is gone, and from a service before tasks had Managers. */
function managerOf(row: TaskLiveRow): Pick<TaskSummary, "manager"> | undefined {
  const { managerAgentId, managerName, managerFace } = row;

  if (managerAgentId == null || managerName == null || managerFace == null) return undefined;

  return { manager: { agentId: managerAgentId, name: managerName, face: managerFace } };
}

/** The task's followers as its row names them, each the assignee where the row's assignee is them; none from a service that does not answer them. */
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

/** The task's sub-task count as its row says it; none for a task with no child, or from a service before it counted them. */
function subTaskCountOf(row: TaskLiveRow): Pick<TaskSummary, "subTasks"> | undefined {
  const total = row.subTaskCount ?? 0;

  return total === 0 ? undefined : { subTasks: { total, finished: row.finishedSubTaskCount ?? 0 } };
}

/** One plan as the list's row says it, its agents in brief (`agentsSummaryOf`) where it has any. */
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
    ...(row.ownerId === NO_TASK_OWNER ? undefined : { ownerId: row.ownerId }),
    ...(row.ownerId === NO_TASK_OWNER || row.ownerName === null
      ? undefined
      : { createdBy: { userId: row.ownerId, name: row.ownerName } }),
    ...originOf(row),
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

/** Who archived an agent as its banner says it: the member where their account stands, the agent acting for them, and why. */
function archivedByOf(row: AgentLiveRow): AgentArchivedBy | undefined {
  const archive = row.archivedBy;

  if (row.archivedAt === null || archive === null) return undefined;

  return {
    by: archive.by,
    ...(row.archiverName === null
      ? undefined
      : { member: { userId: archive.userId, name: row.archiverName } }),
    ...(archive.agentId === undefined
      ? undefined
      : { agent: { id: archive.agentId, name: archive.agentName ?? "" } }),
    ...(archive.reason === undefined ? undefined : { reason: archive.reason }),
    ...(archive.withTask === true ? { withTask: true } : undefined),
  };
}

/** The agents started from an agent, first started first, as its summary's `continuedBy` names them. */
export type ContinuedBy = NonNullable<AgentSummary["continuedBy"]>;

/** An agent started from another as that one's summary names it among its continues and forks, `messageId` the message a fork was made at. */
function continuationOf(row: AgentLiveRow, messageId: string | undefined): ContinuedBy[number] {
  return messageId === undefined
    ? { agentId: row.id, title: row.title, forked: false }
    : { agentId: row.id, title: row.title, forked: true, messageId };
}

/** The Mac a local agent runs on as its summary names it, with no beat; none for one in a sandbox, or whose Mac is gone. */
function macOf(row: AgentLiveRow): AgentSummary["mac"] {
  const { deviceId, deviceName } = row;

  if (row.machine !== AGENT_MACHINE.DEVICE || deviceId == null || deviceName == null) {
    return undefined;
  }

  return { name: deviceName, deviceId };
}

/** Where the agent's sandbox stands as its summary says it; none where no open was recorded, or the statement carries none. */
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

/** One agent as the tabs draw it, on a plan or with none, as the service's summary of it says it, with the agents `continuedBy` from it. */
function agentSummaryOf(
  row: AgentLiveRow,
  pastGrace: boolean,
  continuedBy: ContinuedBy | undefined,
): AgentSummary {
  const servers = (row.disabledServers ?? []).filter(
    (name) => integrationConnectionOf(name) !== undefined,
  );

  const archivedBy = archivedByOf(row);
  const started = runStartedAt(row);
  const turn = agentTurnOf(row);
  const status = statusOf(row, pastGrace);
  const stoppable = status !== AGENT_STATUS.RUNNING || turnStoppable(turnOf(row));
  const runtime = NATIVE_AGENT_RUNTIMES.find((each) => each === row.runtime);

  const permissionMode = Object.values(AGENT_PERMISSION_MODE).find(
    (each) => each === row.permissionMode,
  );

  const mac = macOf(row);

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
    ...(row.contextWindow === CONTEXT_WINDOW.STANDARD
      ? { contextWindow: CONTEXT_WINDOW.STANDARD }
      : undefined),
    ...(runtime === undefined ? undefined : { runtime }),
    title: row.title,
    ...(row.kind === AGENT_KIND.MANAGER ? { kind: AGENT_KIND.MANAGER } : undefined),
    // Note that only a Manager's chat is read by a mark, so a coder's row carries none.
    ...(row.kind === AGENT_KIND.MANAGER && row.readThrough !== undefined
      ? { readThrough: row.readThrough }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.markedUnread === true
      ? { markedUnread: true as const }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.face !== undefined && row.face !== null
      ? { face: row.face }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.saidAt !== undefined && row.saidAt !== null
      ? { saidAt: row.saidAt }
      : undefined),
    ...(row.kind === AGENT_KIND.MANAGER && row.managerRole !== undefined && row.managerRole !== null
      ? { managerRole: row.managerRole }
      : undefined),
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
    ...(row.startedByAgentId == null ? undefined : { startedByAgentId: row.startedByAgentId }),
    ...(row.automationId === null ? undefined : { automationId: row.automationId }),
    ...(row.automationName === null ? undefined : { automationName: row.automationName }),
    ...(row.source == null ? undefined : { source: row.source }),
    ...(owner === undefined ? undefined : { owner }),
    ...(row.startedFrom === null ? undefined : { from: row.startedFrom }),
    ...(continuedBy === undefined ? undefined : { continuedBy }),
    ...(started === undefined ? undefined : { runStartedAt: started }),
    ...(stoppable ? undefined : { stoppable: false }),
    ...(row.sandboxOpen === undefined ? undefined : { sandboxOpen: row.sandboxOpen }),
    ...sandboxOf(row),
    ...(permissionMode === undefined || permissionMode === AGENT_PERMISSION_MODE.FULL_ACCESS
      ? undefined
      : { permissionMode }),
    ...(row.pendingApprovals === undefined || row.pendingApprovals.length === 0
      ? undefined
      : { pendingApprovals: row.pendingApprovals }),
  };
}

/** One agent on a plan as the list carries it, with its own workspace and repository, and when its newest turn ended where one has, its status read with whether its starting grace has ended. */
export function listedAgentOf(
  row: AgentLiveRow,
  pastGrace: boolean,
  continuedBy: ContinuedBy | undefined,
): ListedAgent {
  const settledAt = turnOf(row) === undefined ? null : row.settledAt;

  return {
    ...agentSummaryOf(row, pastGrace, continuedBy),
    // Note that the list carries a coder's read mark too, which its summary leaves out, since the Inbox feed reads an agent that failed by it (`inbox-feed-model.ts`).
    ...(row.readThrough === undefined ? undefined : { readThrough: row.readThrough }),
    ...(row.markedUnread === true ? { markedUnread: true as const } : undefined),
    workspaceId: row.workspaceId,
    repository: row.repository,
    ...(settledAt === null ? undefined : { settledAt }),
  };
}

/** First started first, and by id among those started at one instant, as a plan's agents are listed. */
function firstStarted(a: AgentLiveRow, b: AgentLiveRow): number {
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The first instant the agent's starting grace has ended, which its reader
 * marks it past its grace at (`GracedAgent`); none where its status
 * waits on no grace (`startingGraceEnd`).
 */
export function agentGraceEnd(row: TaskListLiveRows["agents"][number]): number | undefined {
  return startingGraceEnd(turnOf(row), startOf(row));
}

/** The agent's row with whether its starting grace has ended by `now`, as a reader at that one instant holds it. */
function gracedAt(row: AgentLiveRow, now: number): GracedAgent {
  const end = agentGraceEnd(row);

  return { row, pastGrace: end !== undefined && now >= end };
}

/** The reader's pin of an agent; none for one unpinned or archived, since an archived agent stands in no list a pin is drawn in. */
export function agentPinOf(row: AgentLiveRow): TaskAgentPin | undefined {
  const { taskId, pinnedAt, pinPosition } = row;

  if (pinnedAt === null || row.archivedAt !== null) return undefined;
  const at = { agentId: row.id, taskId, pinnedAt };

  return pinPosition === null ? at : { ...at, pinPosition };
}

/** The pull request an agent's row names of every one it opened (`agentMarkedPullRequest`), as the service last read it on GitHub; none where it opened none or stands on no task, whose pull requests are listed under a task. */
export function agentPullRequestOf(row: AgentLiveRow): ListedPullRequest | undefined {
  const marked = markedOfRow(row);
  const { taskId } = row;

  return marked === null || taskId === null
    ? undefined
    : { agentId: row.id, taskId, pullRequest: marked };
}

/** The agents started from each agent by its id (`continuedByOf`); none for an agent nothing was started from. */
type ContinuedByOf = (agentId: string) => ContinuedBy | undefined;

/** The agents started from one agent as its summary names them, from their rows first started first. */
export function continuedByOf(rows: readonly AgentLiveRow[]): ContinuedBy {
  return rows.map((row) => continuationOf(row, row.startedFrom?.messageId));
}

/** The agents started from each agent of `rows`, as one reading at one instant holds them. */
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

/**
 * Every agent on a plan, the archived ones among them, each as the plan's
 * own list of agents names it with its status read at `now`, and with the
 * workspace and repository its own row names, the first
 * started first: what the open plan's tabs and its agents' pages draw, and what the desktop's
 * ledger of agents reads, the archived left out, where it once listed each
 * plan's agents again on a clock.
 */
export function taskAgentsOfLiveRows(rows: TaskListLiveRows, now: number): readonly ListedAgent[] {
  const continuedOf = continuedByAt(rows);

  return rows.agents
    .toSorted(firstStarted)
    .map((row) => listedAgentOf(row, gracedAt(row, now).pastGrace, continuedOf(row.id)));
}

/**
 * The reader's pins of agents, on a plan or on none, the archived ones left
 * out, since an archived agent stands in no list a pin is drawn in: what the
 * sidebar's Pinned section draws beside the pinned plans.
 */
export function taskAgentPinsOfLiveRows(rows: TaskListLiveRows): readonly TaskAgentPin[] {
  return rows.agents.flatMap((row) => {
    const pin = agentPinOf(row);

    return pin === undefined ? [] : [pin];
  });
}

/**
 * Every pull request of each plan that has one, uncapped, in the order its
 * plan's readers name them (`pullRequestLinesOf`): what every reader of a
 * plan's pull requests reads.
 */
export function taskPullRequestsOfLiveRows(rows: TaskListLiveRows): readonly TaskPullRequests[] {
  const byTask = new Map<string, AgentLiveRow[]>();

  for (const row of rows.agents) {
    const { taskId } = row;

    if (taskId !== null) byTask.set(taskId, [...(byTask.get(taskId) ?? []), row]);
  }

  return [...byTask].flatMap(([taskId, agents]) => {
    const pullRequests = pullRequestLinesOf(agents);

    return pullRequests.length === 0 ? [] : [{ taskId, pullRequests }];
  });
}

/**
 * The pull request of every agent whose row keeps one,
 * the archived among them, as the service last read it on GitHub: what a
 * plan's or an agent's tabs offer each agent's Changes by.
 */
export function agentPullRequestsOfLiveRows(rows: TaskListLiveRows): readonly ListedPullRequest[] {
  return rows.agents.flatMap((row) => {
    const pullRequest = agentPullRequestOf(row);

    return pullRequest === undefined ? [] : [pullRequest];
  });
}

/**
 * The plan list as the held read answers it with every archived agent
 * included, as the live rows stand at `now`: the plans newest started
 * first, each with its agents in brief.
 */
export function taskListOfLiveRows(rows: TaskListLiveRows, now: number): TaskListAnswer {
  const lines = new Map(
    taskPullRequestsOfLiveRows(rows).map(({ taskId, pullRequests }) => [taskId, pullRequests]),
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
