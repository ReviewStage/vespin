import {
  arrayReadingKnown,
  itemKind,
  literalsReadingUnknown,
  optionalReadingUnknown,
  taskFollowerSchema,
  WireValueSchema,
} from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import {
  AGENT_MACHINE,
  agentPullRequestSchema,
  agentRunsOnRequestSchema,
  agentStartRequestFields,
  agentStatusSchema,
  agentSummarySchema,
  CHECK_SUMMARY,
  localAgentRefusalSchema,
  PULL_REQUEST_STATE,
  startBrief,
} from "./agent-wire.js";
import { billingRequiredDataSchema } from "./billing-refusal-wire.js";
import { DEVICE_KIND, DEVICE_PLATFORM } from "./device-agent-wire.js";
import { githubRepositoryFullNameSchema } from "./github-repositories-wire.js";
import { commitShaSchema } from "./link-grammar.js";
import { managerFaceSchema } from "./manager-face.js";
import { modelProviderSchema } from "./models-wire.js";
import { pinPositionSchema } from "./pin-order.js";
import { type ReadMark, readMarkSchema } from "./read-mark.js";
import { chosenIdSchema, countedNumber, memberRefSchema, wireUuidSchema } from "./service-wire.js";
import { trimmedText } from "./text-schema.js";

/**
 * task-wire.ts -- a named feature task and its one saved document, as the Tasks tab and the service read them.
 *
 * A task is its owner's name for it and one current document: one free
 * Markdown text (`description-sections.ts`, `docs/TASKS.md`), answered as the
 * document's `body` with no title line, since the name is its own, and an
 * empty `assumptions` list, since its assumptions are a section of the text;
 * the list stays on the wire because every released build, v0.37.0 among
 * them, requires it.
 * The text is written by the task's coding agents through notes, and by the
 * developer whole. The service keeps every save as a
 * revision of the description under the writer who made it, and a task carries its
 * newest as `lastEdit`, which is what the window's "Edited by" line reads,
 * and who last changed each section as `sectionEdits`, by heading.
 * A task may name the GitHub repository it is about, `owner/name` as
 * `github-repositories-wire.ts` spells it, which the service confirms the
 * account reaches through our GitHub App before it keeps it; null is a
 * task with no repository yet, and every task from before repositories.
 * A task may be pinned, which the sidebar lists first; the pin is the
 * account's, so it follows it to every Mac it signs in on. Tasks are no
 * longer archived: a service that still answers a task's `archivedAt` is
 * read with the key ignored.
 * A row of the list also counts the task's coding agents, those at work and
 * those failed, and the pull requests they published
 * (`taskAgentsSummarySchema`); the agents and pull requests themselves are
 * the list followed live's, every one of them.
 * A task belongs to one workspace, which its summary names; a start names
 * the workspace it starts in, or none for the account's first one.
 * A task may be the child of another, to any depth, which its summary names
 * by id.
 * A task is worked by its agents (`TASK_MODE`), which its summary names; a
 * task stored in pilot mode before Pilot was removed is worked by its agents
 * too.
 * A task opened whole also names, by id, the tasks it waits on and the tasks
 * that wait on it, as Linear's blocked-by and blocks.
 * The starting account and the conversation a task resumes in are the
 * service's own and never travel here.
 *
 * Every request refuses a key it does not name, as every request frame on
 * this wire does, so a body cannot smuggle an account or a task id past the
 * bearer and the path that name them. Declared directly with Effect's
 * `Schema.Struct` and exported under its own name.
 */

export const TASK_BOUNDS = {
  /** The most characters a task's name may spell. */
  MAX_NAME_CHARS: 200,
  /** A document body past this is not a description a coding agent can take in one prompt. */
  MAX_BODY_CHARS: 200_000,
  MAX_ASSUMPTIONS: 200,
  MAX_ASSUMPTION_CHARS: 2_000,
  /** The most characters a workspace's id may spell; the service mints them far shorter. */
  MAX_WORKSPACE_ID_CHARS: 200,
  /** The most characters a task's brief may spell: as many as a coding agent's prompt (`AGENT_BOUNDS.MAX_MESSAGE_CHARS`). */
  MAX_BRIEF_CHARS: 16_000,
  /** The most relations a start may make its task in, far past what New task's rows draw. */
  MAX_START_RELATIONS: 20,
} as const;

/** The name a plan started without one stands under until the developer renames it. */
export const UNTITLED_TASK_NAME = "Untitled";

/** A placeholder's angle brackets, as a model answering for nothing wraps the untitled name ("<untitled>"). */
const PLACEHOLDER_BRACKETS = /^<(.*)>$/u;

/** Whether a title names nothing: the untitled name, in any case, bare or in a placeholder's angle brackets. */
export function titlesNothing(title: string): boolean {
  const bare = title.trim().replace(PLACEHOLDER_BRACKETS, "$1").trim();

  return bare.toLowerCase() === UNTITLED_TASK_NAME.toLowerCase();
}

/**
 * Where a task stands: filed for later, to do, under way, or settled one way
 * or the other. A task starts to do, and moves to in progress when a coding
 * agent first starts on it; archiving it is apart from where it stands.
 */
export const TASK_STATUS = {
  BACKLOG: "backlog",
  TODO: "todo",
  IN_PROGRESS: "in-progress",
  DONE: "done",
  CANCELED: "canceled",
} as const;

export type TaskStatus = (typeof TASK_STATUS)[keyof typeof TASK_STATUS];

/**
 * The statuses a task's work is settled in, finished or cut: the two a
 * finish stamps `completedAt` for and counts, an archive keeps, and a
 * blocker holds nothing up in. Every reader takes this one set.
 */
export const TASK_SETTLED = [TASK_STATUS.DONE, TASK_STATUS.CANCELED] as const;

export type TaskSettledStatus = (typeof TASK_SETTLED)[number];

/** Whether a task standing in `status` is settled (`TASK_SETTLED`); none, from a service before statuses, is not. */
export function isTaskSettled(status: TaskStatus | undefined): status is TaskSettledStatus {
  return TASK_SETTLED.some((settled) => settled === status);
}

/**
 * When a settled task was finished: its `completedAt`, else its last save,
 * for one finished before the service kept that. The service orders a
 * settled page by the same rule in SQL (`FINISHED_AT`,
 * `packages/service/src/live/reads/tasks.ts`), which a cursor this answers
 * is read against.
 */
export function taskFinishedAt(task: {
  readonly completedAt?: number | null | undefined;
  readonly updatedAt: number;
}): number {
  return task.completedAt ?? task.updatedAt;
}

/** The order a menu lists the statuses in: the order work moves through them, the settled last. */
export const TASK_STATUS_ORDER: readonly TaskStatus[] = [
  TASK_STATUS.BACKLOG,
  TASK_STATUS.TODO,
  TASK_STATUS.IN_PROGRESS,
  TASK_STATUS.DONE,
  TASK_STATUS.CANCELED,
];

/** How much a task matters; none is a task no one has weighed yet. */
export const TASK_PRIORITY = {
  NONE: "none",
  URGENT: "urgent",
  HIGH: "high",
  MEDIUM: "medium",
  LOW: "low",
} as const;

export type TaskPriority = (typeof TASK_PRIORITY)[keyof typeof TASK_PRIORITY];

/** The order a menu lists the priorities in: the most pressing first, the unweighed last. */
export const TASK_PRIORITY_ORDER: readonly TaskPriority[] = [
  TASK_PRIORITY.URGENT,
  TASK_PRIORITY.HIGH,
  TASK_PRIORITY.MEDIUM,
  TASK_PRIORITY.LOW,
  TASK_PRIORITY.NONE,
];

/**
 * How a task is worked: by the agents its members start on it. A task
 * stored in pilot mode, from before Pilot was removed, keeps that value and
 * is worked by its agents like any other; nothing writes it now.
 */
export const TASK_MODE = {
  AGENT: "agent",
  PILOT: "pilot",
} as const;

export type TaskMode = (typeof TASK_MODE)[keyof typeof TASK_MODE];

export const taskStatusSchema = EffectSchema.Literals(Object.values(TASK_STATUS));

export const taskPrioritySchema = EffectSchema.Literals(Object.values(TASK_PRIORITY));

/** Where a task stands as a reader decodes it: a status this build does not know reads as under way, since a newer service's status is one a task still moves through. */
export const taskStatusReadSchema = literalsReadingUnknown(
  Object.values(TASK_STATUS),
  TASK_STATUS.IN_PROGRESS,
);

/** How much a task matters as a reader decodes it: a priority this build does not know reads as none. */
export const taskPriorityReadSchema = literalsReadingUnknown(
  Object.values(TASK_PRIORITY),
  TASK_PRIORITY.NONE,
);

export const taskModeSchema = EffectSchema.Literals(Object.values(TASK_MODE));

/** How a task is worked as a reader decodes it: a mode this build does not know reads as worked by its agents, as every task is. */
const taskModeReadSchema = literalsReadingUnknown(Object.values(TASK_MODE), TASK_MODE.AGENT);

/**
 * The member a task is assigned to, by their account's id, as a start or a
 * change names them: a member of the task's workspace, which the service
 * confirms before it keeps them.
 */
export const taskAssigneeIdSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(200),
);

/** A task's number in its workspace, counted from one; its key is the workspace's prefix and this (`workspace-key.ts`). */
export const taskNumberSchema = EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1));

/**
 * A workspace's id as the service minted it: Better Auth's own generated
 * string rather than a UUID, so bounded text and nothing more.
 */
export const workspaceIdSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(TASK_BOUNDS.MAX_WORKSPACE_ID_CHARS),
);

const descriptionAssumptionSchema = EffectSchema.Struct({
  /** The assumption as one plain sentence. */
  text: trimmedText(TASK_BOUNDS.MAX_ASSUMPTION_CHARS),
});

/** The one saved description of a task, replaced whole by every save. */
const descriptionSchema = EffectSchema.Struct({
  /** The description's whole text, as written. */
  body: EffectSchema.String.check(EffectSchema.isMaxLength(TASK_BOUNDS.MAX_BODY_CHARS)),
  assumptions: EffectSchema.Array(descriptionAssumptionSchema).check(
    EffectSchema.isMaxLength(TASK_BOUNDS.MAX_ASSUMPTIONS),
  ),
});

export type Description = typeof descriptionSchema.Type;

/** A task's repository as a request names it: a full name, or null for none. */
const repositoryChoiceSchema = EffectSchema.NullOr(githubRepositoryFullNameSchema);

/**
 * Where a task's coding agents run, as a released desktop still names it on
 * a task's create or change, in a Start's own shape
 * (`agentRunsOnRequestSchema`). A task holds no place, each agent its own,
 * so the service reads it only for those builds: a create runs the agent it
 * starts there and keeps it as the starter's last pick, and a change ignores
 * it.
 */
const taskRunsOnRequestSchema = agentRunsOnRequestSchema;

export type TaskRunsOnRequest = typeof taskRunsOnRequestSchema.Type;

/**
 * The coding agent a task's start starts on it: an agent Start's own fields
 * (`agent-wire.ts`), its key, which a retry carries again, the choice,
 * a prompt and its files, the servers switched off, where it runs, the
 * repositories it works in beside the task's, the branch its checkout is
 * cloned at, its title, and its permission mode, held to the same
 * words-or-files rule, but never `from` or a note, since a new task has no
 * agent to take over from. The prompt travels as `prompt`, the key the
 * desktop's own Start params name it by: the `task` an agent Start's body
 * spells it as is a released desktop's, which never sends this.
 */
const taskAgentStartSchema = EffectSchema.Struct({
  idempotencyKey: agentStartRequestFields.idempotencyKey,
  model: agentStartRequestFields.model,
  effort: agentStartRequestFields.effort,
  contextWindow: agentStartRequestFields.contextWindow,
  prompt: agentStartRequestFields.prompt,
  attachments: agentStartRequestFields.attachments,
  disabledServers: agentStartRequestFields.disabledServers,
  runsOn: agentStartRequestFields.runsOn,
  branch: agentStartRequestFields.branch,
  title: agentStartRequestFields.title,
  permissionMode: agentStartRequestFields.permissionMode,
  /** An agent handed nothing, as Talk in New task's box starts one, whose first words are said on the call that opens on it. */
  blank: agentStartRequestFields.blank,
  /** The repositories beside the task's, which released desktop builds send and the service passes over: the agent is started in the task's repository alone. */
  alsoRepositories: EffectSchema.optionalKey(
    EffectSchema.Array(
      EffectSchema.Struct({
        repository: EffectSchema.String,
        branch: EffectSchema.optionalKey(EffectSchema.String),
      }),
    ),
  ),
}).check(startBrief);

export type TaskAgentStart = typeof taskAgentStartSchema.Type;

/** Whether a start asking for an agent asks for no planning phase beside it: the agent is the start, so no call is opened on the plan. */
function agentStartsUnplanned(request: { agent?: TaskAgentStart; planning?: boolean }): boolean {
  return request.agent === undefined || request.planning !== true;
}

/** Which side of a block the other task stands on, as the task a change names reads it: one it waits on, or one that waits on it. */
export const TASK_BLOCK_RELATION = {
  BLOCKED_BY: "blocked-by",
  BLOCKS: "blocks",
} as const;

export type TaskBlockRelation = (typeof TASK_BLOCK_RELATION)[keyof typeof TASK_BLOCK_RELATION];

/**
 * How a task starts related to another, from the new task's side: blocked by
 * the other or blocking it (`TASK_BLOCK_RELATION`, spelled the same), a
 * sub-task of the other, or the other's parent. Note that the tree kinds are
 * spelled from the new task's side, where `TASK_RELATION_KIND` spells a
 * relation as the other task stands to the one named, so a sub-task of X
 * here is what X's own relations list as its parent.
 */
export const TASK_CREATE_RELATION_KIND = {
  ...TASK_BLOCK_RELATION,
  SUB_TASK_OF: "sub-task-of",
  PARENT_OF: "parent-of",
} as const;

export type TaskCreateRelationKind =
  (typeof TASK_CREATE_RELATION_KIND)[keyof typeof TASK_CREATE_RELATION_KIND];

/** The relation a start makes its task in: the other task, which the starter reaches in the same workspace, and how the new task stands to it. */
const taskCreateRelationSchema = EffectSchema.Struct({
  kind: EffectSchema.Literals(Object.values(TASK_CREATE_RELATION_KIND)),
  taskId: wireUuidSchema,
});

export type TaskCreateRelation = typeof taskCreateRelationSchema.Type;

/** The relations a start asks, by either door: `relations`, or the old door's one `relation` as a list of one; none where it names neither. */
export function startRelationsOf(request: {
  readonly relation?: TaskCreateRelation;
  readonly relations?: readonly TaskCreateRelation[];
}): readonly TaskCreateRelation[] {
  if (request.relations !== undefined) return request.relations;

  return request.relation === undefined ? [] : [request.relation];
}

/** What a start names of what its defaults fill in; each left out is the default's. */
export interface TaskStartAsked {
  readonly name?: string | undefined;
  readonly status?: TaskStatus | undefined;
  readonly priority?: TaskPriority | undefined;
  /** The repository named, null for none; left out for the tree's, or none at the top. */
  readonly repository?: string | null | undefined;
  /** The member it is assigned to, null for no one; left out for its parent's, or no one at the top. */
  readonly assigneeId?: string | null | undefined;
  /** The Manager it is under, null for none; left out for its parent's, or none at the top. */
  readonly managerAgentId?: string | null | undefined;
}

/** The tree a start joins, as far as the start takes from it: the task it starts under, and a task it starts over. */
export interface TaskStartTree {
  readonly parent?:
    | {
        readonly repository: string | null;
        readonly assigneeId: string | null;
        readonly managerAgentId: string | null;
      }
    | undefined;
  readonly child?: { readonly repository: string | null } | undefined;
}

/** A new task's standing as it starts, every default filled in. */
export interface TaskStartDefaults {
  readonly name: string;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly repository: string | null;
  readonly assigneeId: string | null;
  /** The Manager the start names; null where it names none. */
  readonly managerAgentId: string | null;
  /** The parent's Manager, taken where the start names none, which the service gives the child only where it still admits it; null for none. */
  readonly inheritedManagerAgentId: string | null;
}

/**
 * The defaults of a new task, the one statement of them the service's write
 * and the host's drawn row both read: its name trimmed, or Untitled; to do
 * and unweighed; the tree's repository, its parent's before its child's, over
 * the one named; and, where it names none, its parent's assignee and Manager.
 */
export function taskStartDefaults(
  asked: TaskStartAsked,
  tree: TaskStartTree = {},
): TaskStartDefaults {
  const { parent } = tree;
  const joined = parent ?? tree.child;
  const named = asked.name?.trim() ?? "";
  const inherited = asked.managerAgentId === undefined ? parent?.managerAgentId : undefined;

  return {
    name: named.length > 0 ? named : UNTITLED_TASK_NAME,
    status: asked.status ?? TASK_STATUS.TODO,
    priority: asked.priority ?? TASK_PRIORITY.NONE,
    repository: joined === undefined ? (asked.repository ?? null) : joined.repository,
    assigneeId: (asked.assigneeId === undefined ? parent?.assigneeId : asked.assigneeId) ?? null,
    managerAgentId: asked.managerAgentId ?? null,
    inheritedManagerAgentId: inherited ?? null,
  };
}

/**
 * The status columns of a task moved to `status` at `now`: a settled status
 * stamps when it was finished, and an open one clears the stamp, so a Done or
 * Canceled task always holds one and an open one never does. The service's
 * write and the host's drawn row both read it, each in its own time's shape.
 */
export function taskStatusColumns<Time>(status: TaskStatus, now: Time) {
  return { status, completedAt: isTaskSettled(status) ? now : null };
}

/** What a change to a task names that its assignee follows from. */
export interface AssigneeChange {
  /** The member it names, null for no one; left out where it names none. */
  readonly assigneeId?: string | null | undefined;
  readonly status?: TaskStatus | undefined;
  /** False where the change never assigns its mover, as an agent's does not. */
  readonly assignsMover?: boolean | undefined;
}

/** A task as it stood before the change, as far as its assignee follows from it. */
export interface AssigneeStanding {
  readonly status: TaskStatus;
  readonly assigneeId: string | null;
}

/** Who makes the change, and, where it moves the task to another workspace, who of them is a member there. */
export interface AssigneeMover {
  readonly moverId: string;
  readonly moved?: { readonly moverMember: boolean; readonly assigneeMember: boolean } | undefined;
}

/**
 * The assignee a change leaves a task with; undefined where it writes none.
 * One the change names wins. A task moved to a workspace its assignee is no
 * member of goes unassigned. A task no one is on is its mover's once it moves
 * into progress, as Linear's start assigns, unless the change never assigns
 * its mover or the mover is no member where it lands. The service's write and
 * the host's drawn row both read it.
 */
export function assigneeAfterChange(
  change: AssigneeChange,
  standing: AssigneeStanding,
  { moverId, moved }: AssigneeMover,
): string | null | undefined {
  if (change.assigneeId !== undefined) return change.assigneeId;

  if (moved !== undefined && standing.assigneeId !== null && !moved.assigneeMember) return null;

  const started =
    change.assignsMover !== false &&
    change.status === TASK_STATUS.IN_PROGRESS &&
    standing.status !== TASK_STATUS.IN_PROGRESS &&
    standing.assigneeId === null &&
    (moved === undefined || moved.moverMember);

  return started ? moverId : undefined;
}

/**
 * Whether a blocker holds up the task waiting on it: one still open does;
 * one settled does not, nor one the reader does not hold, settled past the
 * list's window or out of its reach, since the service counts only open
 * blockers the reader reaches (`taskBlockedFor`).
 */
export function blocksWork(
  blocker: { readonly status?: TaskStatus | undefined } | undefined,
): boolean {
  return blocker !== undefined && !isTaskSettled(blocker.status);
}

/** Whether a start names its relations through one door at most: `relations`, or the old door's `relation`, never both. */
function relationsThroughOneDoor(request: {
  relation?: TaskCreateRelation;
  relations?: readonly TaskCreateRelation[];
}): boolean {
  return request.relation === undefined || request.relations === undefined;
}

/** Whether a start names its parent one way at most: `parentTaskId`, or its relations, which say the same of a sub-task and more. */
function relationNamedOnce(request: {
  parentTaskId?: string;
  relation?: TaskCreateRelation;
  relations?: readonly TaskCreateRelation[];
}): boolean {
  return request.parentTaskId === undefined || startRelationsOf(request).length === 0;
}

/** Whether a start's relations name one parent at most, since a task has one, and each other task once, since a task takes one relation to another. */
function relationsEachOnce(request: {
  relation?: TaskCreateRelation;
  relations?: readonly TaskCreateRelation[];
}): boolean {
  const relations = startRelationsOf(request);

  const parents = relations.filter(
    (relation) => relation.kind === TASK_CREATE_RELATION_KIND.SUB_TASK_OF,
  );

  const named = new Set(relations.map((relation) => relation.taskId));

  return parents.length <= 1 && named.size === relations.length;
}

/**
 * Starting a plan (POST): its name where one is given, the repository it is
 * about where one is chosen, the workspace it starts in where one is named,
 * and the account's first workspace where none is; the document starts
 * empty, and `planning` false is a task started without its planning phase,
 * whose window opens no call on it. A name left out, or nothing but whitespace, starts the plan as
 * `UNTITLED_TASK_NAME` until it is renamed. An `agent` starts a coding
 * agent on the task in the same request, as the agent's own Start would
 * (`taskAgentStartSchema`): it implies `planning: false`, so naming both is
 * refused, and the service refuses it without a repository, as it refuses
 * an agent's Start on a task with none, before anything is written. A
 * brief is the developer's own words about the task, which the app is handed
 * beside the description to plan from; one left out, or nothing but whitespace,
 * starts the task with none. A brief beside `planning: false` or an `agent`
 * is kept rather than refused, and goes unread until a call is opened on the
 * task, since that start opens none. A task starts to do and unweighed
 * unless `status` and `priority` say otherwise, and assigned to no one
 * unless `assigneeId` names a member of its workspace, and under no Manager
 * unless `managerAgentId` names an unarchived Manager of its workspace, else
 * refused as invalid. A task holds no place
 * to run: the agent the start asks for runs where its own `runsOn` names,
 * else where the start's `runsOn` names, which only a released desktop sends
 * and which is kept as the starter's last pick where no agent is asked for,
 * else where any Start naming none runs (`agent-wire.ts`'s
 * `agentStartRequestFields`).
 * A `parentTaskId` makes it the child of a task the starter reaches in the
 * same workspace, to any depth: the child takes its parent's repository, so
 * a start naming another repository is refused
 * (`HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED`), and a parent the starter
 * cannot reach is not found. `relations` start the task related to others
 * the starter reaches in the same workspace, written in the start's own
 * transaction, so the task and every relation land together or not at all,
 * and one refused leaves no task behind. Each is one of: a sub-task of the
 * other, which is `parentTaskId` by another name, so naming both is
 * refused, as more than one is, since a task has one parent; the other's
 * parent, which takes that task's repository as a sub-task takes its
 * parent's (`HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED`), so every task of
 * the tree a start joins shares one, and is refused where that task has a
 * parent already (`HOSTED_API_ERROR.TASK_PARENT_HELD`), since a start
 * takes no parent's place; or a block on either side, under the blocks' own
 * rules (`taskBlockRequestSchema`). No task is named twice, since a task
 * takes one relation to another, and any other task out of reach is not
 * found. `relation` is the old door, which desktop builds already released
 * send: it reads as `relations` of one, and naming both is refused.
 * A released desktop may still send `mode`, from when a task could be
 * worked by a pilot, which is accepted and ignored: every task started is
 * worked by its agents.
 * A released desktop may still send `linearIssueId` or `issues`, from when a
 * task could link issues, which are accepted and ignored. An `id` makes the
 * task under the id its maker chose (`chosenIdSchema`); one sent again
 * answers the task it made, its agent started under the agent's own key.
 */
export const taskCreateRequestSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  name: EffectSchema.optionalKey(
    EffectSchema.Trim.check(EffectSchema.isMaxLength(TASK_BOUNDS.MAX_NAME_CHARS)),
  ),
  workspaceId: EffectSchema.optionalKey(workspaceIdSchema),
  repository: EffectSchema.optionalKey(repositoryChoiceSchema),
  linearIssueId: EffectSchema.optionalKey(WireValueSchema),
  issues: EffectSchema.optionalKey(WireValueSchema),
  planning: EffectSchema.optionalKey(EffectSchema.Boolean),
  agent: EffectSchema.optionalKey(taskAgentStartSchema),
  runsOn: EffectSchema.optionalKey(taskRunsOnRequestSchema),
  brief: EffectSchema.optionalKey(
    EffectSchema.Trim.check(EffectSchema.isMaxLength(TASK_BOUNDS.MAX_BRIEF_CHARS)),
  ),
  status: EffectSchema.optionalKey(taskStatusSchema),
  priority: EffectSchema.optionalKey(taskPrioritySchema),
  assigneeId: EffectSchema.optionalKey(taskAssigneeIdSchema),
  /** The Manager the task starts under; null, or none, for no Manager. */
  managerAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(wireUuidSchema)),
  parentTaskId: EffectSchema.optionalKey(wireUuidSchema),
  /** The old door, which released desktop builds send: one relation, read as `relations` of one. */
  relation: EffectSchema.optionalKey(taskCreateRelationSchema),
  relations: EffectSchema.optionalKey(
    EffectSchema.Array(taskCreateRelationSchema).check(
      EffectSchema.isMaxLength(TASK_BOUNDS.MAX_START_RELATIONS),
    ),
  ),
  mode: EffectSchema.optionalKey(taskModeSchema),
}).check(
  EffectSchema.makeFilter(agentStartsUnplanned),
  EffectSchema.makeFilter(relationsThroughOneDoor),
  EffectSchema.makeFilter(relationNamedOnce),
  EffectSchema.makeFilter(relationsEachOnce),
);

export type TaskCreateRequest = typeof taskCreateRequestSchema.Type;

/** Renaming a task (PATCH): its new name, under the same rules as the name it started with. */
export const taskRenameRequestSchema = EffectSchema.Struct({
  name: trimmedText(TASK_BOUNDS.MAX_NAME_CHARS),
});

export type TaskRenameRequest = typeof taskRenameRequestSchema.Type;

/** Whether an update names anything to change: one that names nothing is refused rather than answered unchanged. */
function updateNamesAChange(update: {
  name?: string;
  repository?: string | null;
  pinned?: boolean;
  pinPosition?: string;
  readMark?: ReadMark;
  archived?: boolean;
  workspaceId?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string | null;
  managerAgentId?: string | null;
  stopAgents?: boolean;
  runsOn?: TaskRunsOnRequest;
}): boolean {
  return Object.keys(update).length > 0;
}

/** Whether a position comes with the pin it places: a plan is given one only as it is pinned, never as it is unpinned. */
function positionIsPinned(update: { pinned?: boolean; pinPosition?: string }): boolean {
  return update.pinPosition === undefined || update.pinned === true;
}

/**
 * Changing a task (PATCH): its name, its repository, whether it is pinned,
 * where its pin stands in the sidebar's Pinned section (`pin-order.ts`),
 * which comes only with `pinned: true` and pins a plan not yet pinned, the
 * asking member's own read mark (`read-mark.ts`),
 * whether it is archived, the workspace it moves to, where it stands, how
 * much it matters, who it is assigned to, or any of them at once. A rename is one of these; a repository is confirmed reachable by the
 * workspace before it is kept, and null clears it. An assignee is confirmed a
 * member of the task's workspace before it is kept, and null clears it. A
 * Manager is confirmed an unarchived Manager of the task's workspace before
 * it is kept, else refused as invalid, the one it is under already passing
 * archived, and null clears it. A move is the task's
 * owner's alone, into a workspace they are a member of whose GitHub reaches
 * the task's repository, and lets its assignee go where they are no member
 * there, and its Manager go unless the move names one there.
 * A move to Done or Canceled archives the task's idle agents; with
 * `stopAgents`, which the member confirmed, it stops the running ones first
 * and archives them too, and a build from before it names none.
 * A task holds no place to run, so `runsOn`, which a released desktop still
 * sends, is read so that build's change decodes, and changes nothing.
 */
export const taskUpdateRequestSchema = EffectSchema.Struct({
  name: EffectSchema.optionalKey(trimmedText(TASK_BOUNDS.MAX_NAME_CHARS)),
  repository: EffectSchema.optionalKey(repositoryChoiceSchema),
  pinned: EffectSchema.optionalKey(EffectSchema.Boolean),
  pinPosition: EffectSchema.optionalKey(pinPositionSchema),
  /** What the change makes of the asking member's own read mark (`read-mark.ts`). */
  readMark: EffectSchema.optionalKey(readMarkSchema),
  archived: EffectSchema.optionalKey(EffectSchema.Boolean),
  workspaceId: EffectSchema.optionalKey(workspaceIdSchema),
  status: EffectSchema.optionalKey(taskStatusSchema),
  priority: EffectSchema.optionalKey(taskPrioritySchema),
  assigneeId: EffectSchema.optionalKey(EffectSchema.NullOr(taskAssigneeIdSchema)),
  /** The Manager the task is under; null for none. */
  managerAgentId: EffectSchema.optionalKey(EffectSchema.NullOr(wireUuidSchema)),
  /** With a move to Done or Canceled, whether the task's running agents are stopped and archived with it. */
  stopAgents: EffectSchema.optionalKey(EffectSchema.Boolean),
  runsOn: EffectSchema.optionalKey(taskRunsOnRequestSchema),
}).check(EffectSchema.makeFilter(updateNamesAChange), EffectSchema.makeFilter(positionIsPinned));

export type TaskUpdateRequest = typeof taskUpdateRequestSchema.Type;

/** What a change of where a task stands names: its status, its priority, who it is assigned to (null for no one), the Manager it is under (null for none), or any of them. */
export type TaskStanding = Pick<
  TaskUpdateRequest,
  "status" | "priority" | "assigneeId" | "managerAgentId"
>;

/** Whether a block change adds the block or takes it away. */
export const TASK_BLOCK_CHANGE = {
  ADD: "add",
  REMOVE: "remove",
} as const;

/**
 * One block of the task the path names, added or taken away (POST): the
 * other task, of the same workspace, and the side it stands on. A block is
 * advice, as Linear's is; one that would close a cycle is refused
 * (`HOSTED_API_ERROR.TASK_BLOCK_CYCLE`), and adding a block that stands, or
 * taking away one that does not, changes nothing.
 */
export const taskBlockRequestSchema = EffectSchema.Struct({
  change: EffectSchema.Literals(Object.values(TASK_BLOCK_CHANGE)),
  relation: EffectSchema.Literals(Object.values(TASK_BLOCK_RELATION)),
  taskId: wireUuidSchema,
});

export type TaskBlockRequest = typeof taskBlockRequestSchema.Type;

/**
 * Setting the parent of the task the path names (POST), or clearing it with
 * null: the parent, a task of the same workspace the caller reaches and
 * working in the task's own repository
 * (`HOSTED_API_ERROR.CHILD_REPOSITORY_LOCKED`), and neither the task nor one
 * of its descendants (`HOSTED_API_ERROR.TASK_PARENT_CYCLE`). Where the
 * task's agents run stays its own. A parent that stands so already changes
 * nothing, and clearing always lands.
 */
export const taskParentRequestSchema = EffectSchema.Struct({
  parentTaskId: EffectSchema.NullOr(wireUuidSchema),
});

export type TaskParentRequest = typeof taskParentRequestSchema.Type;

/**
 * How another task stands to the task a change names: one it waits on, one
 * that waits on it, its sub-task (a child of it), or its parent. The first
 * two are a block's sides (`TASK_BLOCK_RELATION`), spelled the same.
 */
export const TASK_RELATION_KIND = {
  ...TASK_BLOCK_RELATION,
  SUB_TASK: "sub-task",
  PARENT: "parent",
} as const;

export type TaskRelationKind = (typeof TASK_RELATION_KIND)[keyof typeof TASK_RELATION_KIND];

/** A relation's kind change names two kinds, since one moved to where it stands is no change. */
function kindsDiffer(change: { readonly from: TaskRelationKind; readonly to: TaskRelationKind }) {
  return change.from !== change.to;
}

/**
 * One relation of the task the path names moved to another kind (POST): the
 * other task, the kind it stood in, and the kind it moves to, in one
 * transaction, so taking the old away and adding the new either both land
 * or neither does. A block added keeps the blocks' rules
 * (`HOSTED_API_ERROR.TASK_BLOCK_CYCLE`), and a parent set, the other's or the
 * task's own, keeps the parent's (`taskParentRequestSchema`). A relation that
 * did not stand in the kind it leaves is left alone, and the new one is
 * added still.
 */
export const taskRelationChangeRequestSchema = EffectSchema.Struct({
  taskId: wireUuidSchema,
  from: EffectSchema.Literals(Object.values(TASK_RELATION_KIND)),
  to: EffectSchema.Literals(Object.values(TASK_RELATION_KIND)),
}).check(EffectSchema.makeFilter(kindsDiffer));

export type TaskRelationChangeRequest = typeof taskRelationChangeRequestSchema.Type;

/**
 * A repository the account pinned in the sidebar, and the instant it was
 * pinned: a pinned repository's group of tasks stands above the others,
 * newest pinned first. A pin is the account's, so it follows it to every
 * Mac it signs in on, as a task's pin does, and it names the repository and
 * nothing more, so pinning one asks GitHub nothing.
 */
export const repositoryPinSchema = EffectSchema.Struct({
  repository: githubRepositoryFullNameSchema,
  pinnedAt: countedNumber,
});

export type RepositoryPin = typeof repositoryPinSchema.Type;

export const REPOSITORY_PIN_BOUNDS = {
  /** The most repositories one account may hold pinned; a pin past it is refused, and nothing is written. */
  MAX_PINS: 50,
} as const;

/** The account's pinned repositories, newest pinned first (GET, and every PUT's answer). */
export const repositoryPinsAnswerSchema = EffectSchema.Struct({
  pins: EffectSchema.Array(repositoryPinSchema),
});

/**
 * A pin's answer (PUT): the pins as they then stand, and the transaction
 * that wrote them, which a follower of the sidebar waits for before it draws
 * the pin as done; absent where the pin changed no row.
 */
export const repositoryPinsWrittenSchema = EffectSchema.Struct({
  ...repositoryPinsAnswerSchema.fields,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export type RepositoryPinsWritten = typeof repositoryPinsWrittenSchema.Type;

/** Pinning a repository, or unpinning it (PUT): asking twice for either moves nothing, and a pin keeps the instant it was first made. */
export const repositoryPinRequestSchema = EffectSchema.Struct({
  repository: githubRepositoryFullNameSchema,
  pinned: EffectSchema.Boolean,
});

/**
 * The task list's query (GET): `archived=include` lists the archived tasks
 * among the rest, each carrying its `archivedAt`. Without it they are left
 * out, which is what a build from before archiving asks.
 */
export const TASK_LIST_QUERY = {
  ARCHIVED: "archived",
} as const;

/** What the list's `archived` query may say. */
export const TASK_LIST_ARCHIVED = {
  INCLUDE: "include",
} as const;

/**
 * Who wrote a revision of a description: the developer, a coding agent, or,
 * for the one revision a description from before history starts with, nobody
 * the service can name.
 */
export const DESCRIPTION_ACTOR = {
  DEVELOPER: "developer",
  AGENT: "agent",
  EARLIER: "earlier",
} as const;

export type DescriptionActor = (typeof DESCRIPTION_ACTOR)[keyof typeof DESCRIPTION_ACTOR];

/** Who made a task: its member by hand, or a coding agent acting for them; never `earlier`, which names no maker. */
export type TaskCreatorActor = Exclude<DescriptionActor, typeof DESCRIPTION_ACTOR.EARLIER>;

/**
 * Who made a task where its member did not make it by hand: a coding agent
 * acting for them, by the agent's id while its row stands, which the window
 * reads its title, harness, automation, and task from among the agents it
 * already lists.
 */
const taskOriginSchema = EffectSchema.Struct({
  actor: EffectSchema.Literal(DESCRIPTION_ACTOR.AGENT),
  agentId: EffectSchema.optionalKey(wireUuidSchema),
});

export type TaskOrigin = typeof taskOriginSchema.Type;

/**
 * Where a task's newest agent runs, kept for released desktops, which draw a
 * task's agent rows and Runs on chip from it; a task holds no place of its
 * own. Said only where that agent runs on a device: which one by its id,
 * whose it is, since only that member's agents run on it, and the name it
 * registered with, what kind of device it is, its platform, which its glyph
 * follows and which a service older than it leaves out, and the epoch
 * milliseconds it last beat, which a window does not judge by, since its own
 * clock may differ from the service's: it reads the beats from
 * `hosts.presence` (`deviceStanding`). The device and its owner are absent
 * once the device's row is gone.
 */
const taskRunsOnSchema = EffectSchema.Struct({
  machine: EffectSchema.Literal(AGENT_MACHINE.DEVICE),
  deviceId: EffectSchema.optionalKey(wireUuidSchema),
  owner: EffectSchema.optionalKey(memberRefSchema),
  device: EffectSchema.optionalKey(
    EffectSchema.Struct({
      name: EffectSchema.String,
      /** A kind this build does not know reads as a host, which every device runs. */
      kind: literalsReadingUnknown(Object.values(DEVICE_KIND), DEVICE_KIND.HOST),
      /** A platform this build does not know reads as unsaid, as from a service older than it. */
      platform: optionalReadingUnknown(EffectSchema.Literals(Object.values(DEVICE_PLATFORM))),
      seenAt: countedNumber,
    }),
  ),
});

export type TaskRunsOn = typeof taskRunsOnSchema.Type;

/** The Manager a task is under, as a task names it: the Manager's agent id, its name, and its face. */
export const taskManagerRefSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  name: EffectSchema.String,
  face: managerFaceSchema,
});

export type TaskManagerRef = typeof taskManagerRefSchema.Type;

const taskSummaryFields = {
  id: wireUuidSchema,
  /** The workspace the task belongs to. */
  workspaceId: workspaceIdSchema,
  name: trimmedText(TASK_BOUNDS.MAX_NAME_CHARS),
  /** Epoch milliseconds the task was started. */
  createdAt: countedNumber,
  /** Epoch milliseconds the document was last saved; the start, before any save. */
  updatedAt: countedNumber,
  /** The GitHub repository the task is about, `owner/name`; null before one is chosen. */
  repository: repositoryChoiceSchema,
  /** Epoch milliseconds the task was pinned; absent while it is not, and from a service before pinning. */
  pinnedAt: EffectSchema.optionalKey(countedNumber),
  /** Where the reader's pin stands in the sidebar's Pinned section once they dragged it (`pin-order.ts`); absent while it stands by `pinnedAt`. */
  pinPosition: EffectSchema.optionalKey(EffectSchema.String),
  /** Epoch milliseconds the reader read the task through (`read-mark.ts`), the service's instant; absent from a service before read marks were kept. */
  readThrough: EffectSchema.optionalKey(countedNumber),
  /** Whether the reader marked the task unread and has not opened it since; absent from a service before read marks were kept. */
  markedUnread: EffectSchema.optionalKey(EffectSchema.Boolean),
  /**
   * The account that started the task, its owner, which alone may move it to
   * another workspace; absent once their account is gone, when no one may.
   */
  ownerId: EffectSchema.optionalKey(EffectSchema.String),
  /**
   * The owner by id and the name their account holds now, as the task's ⋯
   * menu says who created it; absent once their account is gone, and from a
   * service before it was sent.
   */
  createdBy: EffectSchema.optionalKey(memberRefSchema),
  /**
   * Who made the task for `createdBy`, where they did not make it by hand: a
   * coding agent; absent for a task its member made by hand, and from a
   * service before it was sent, and a maker this build does not know reads
   * as one by hand.
   */
  origin: optionalReadingUnknown(taskOriginSchema),
  /** Where the task stands; absent from a service before tasks had one. */
  status: EffectSchema.optionalKey(taskStatusReadSchema),
  /**
   * Epoch milliseconds the task's status last moved to Done or Canceled;
   * absent while it stands in any other, and from a service before this was
   * kept, where a settled task counts as finished at `updatedAt`.
   */
  completedAt: EffectSchema.optionalKey(countedNumber),
  /** How much the task matters; absent from a service before tasks had one. */
  priority: EffectSchema.optionalKey(taskPriorityReadSchema),
  /** The task's number in its workspace, which its key is drawn from with the workspace's prefix; absent from a service before tasks had one. */
  number: EffectSchema.optionalKey(taskNumberSchema),
  /**
   * The member the task is assigned to, by id and the name their account
   * holds now; absent while no one is, and from a service before tasks could
   * be assigned.
   */
  assignee: EffectSchema.optionalKey(memberRefSchema),
  /**
   * The Manager the task is under, apart from its assignee: its agent id,
   * its name, and its face, as they stand now; absent while it is under
   * none, and from a service before tasks had Managers.
   */
  manager: EffectSchema.optionalKey(taskManagerRefSchema),
  /**
   * Where the task's newest agent runs (`taskRunsOnSchema`), kept for
   * released desktops alone: absent for the cloud, for a task with no agent,
   * and from a service before tasks said; a place this build does not know
   * reads as unsaid.
   */
  runsOn: optionalReadingUnknown(taskRunsOnSchema),
  /** The task this one is a child of; absent for a task at the top, and from a service before child tasks. */
  parentTaskId: EffectSchema.optionalKey(wireUuidSchema),
  /**
   * How many of the task's direct children the reader reaches, and how many
   * of them are finished (done or canceled), as the service counts them over
   * every task, the ones a list does not hold among them; absent for a task
   * with none, and from a service before it counted them.
   */
  subTasks: EffectSchema.optionalKey(
    EffectSchema.Struct({ finished: countedNumber, total: countedNumber }),
  ),
  /** How the task is worked; absent from a service before modes, where every task is worked by its agents. */
  mode: EffectSchema.optionalKey(taskModeReadSchema),
  /**
   * True while a task it waits on (`blockedBy`) is neither done nor
   * canceled, as its sidebar row is marked; absent while none is, and from a
   * service before blocks.
   */
  blocked: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  /**
   * The tasks this one waits on, by id, the earliest added first, each one
   * the reader reaches, empty where there are none; absent from a service
   * before blocks, and from a list's row before rows carried them.
   */
  blockedBy: EffectSchema.optionalKey(EffectSchema.Array(wireUuidSchema)),
  /** The tasks that wait on this one, on the same terms as `blockedBy`. */
  blocks: EffectSchema.optionalKey(EffectSchema.Array(wireUuidSchema)),
  /**
   * True where an automation's run made the task for itself alone, which
   * the sidebar lets go once the run finished and holds nothing of the
   * reader's; absent for any other task, a same-agent automation's standing
   * task among them, and from a service before it.
   */
  madeByRun: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  /**
   * The members following the task, the earliest to follow first, each
   * with whether they are its assignee and whether its agents may use their
   * machines (`@repo/wire`'s `taskFollowerSchema`); absent from a service
   * before it.
   */
  followers: EffectSchema.optionalKey(EffectSchema.Array(taskFollowerSchema)),
};

/**
 * The most agents and the most pull requests the held list (GET) names of
 * each task, kept for released clients only: every released desktop and
 * command line, v0.37.0 and cli-v0.4.0 among them, requires both lists and
 * refuses a longer one. Nothing in this build reads them; the window reads every agent and
 * pull request of a task from the list it follows live.
 */
export const RELEASED_CLIENT_TASK_LINES = 3;

/** One of a task's coding agents as the held list names it for a released client: what it is called and runs on, where it stands, since when, and who started it. */
const taskAgentLineSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  /** The agent's title; null where it has none, when it is named by its model. */
  title: EffectSchema.NullOr(EffectSchema.String),
  /** AI Gateway's catalog id, such as `anthropic/claude-opus-5.5`. */
  model: EffectSchema.String,
  effort: EffectSchema.String,
  status: agentStatusSchema,
  /**
   * Epoch milliseconds: when its run began while it works, and when its
   * newest turn ended once it has; absent where neither is known.
   */
  at: EffectSchema.optionalKey(countedNumber),
  /**
   * The member who started the agent, whose provider key pays for it and
   * whose Mac its commands run on; absent once their account is gone, and
   * from a service before it.
   */
  startedBy: EffectSchema.optionalKey(memberRefSchema),
  /** The automation whose run started the agent; absent for one started by hand, once that automation is deleted, and from a service before it. */
  automationId: EffectSchema.optionalKey(wireUuidSchema),
});

export type TaskAgentLine = typeof taskAgentLineSchema.Type;

/** A pull request one of a task's agents opened, as GitHub last answered the service: where it stands and its size. */
const taskPullRequestLineSchema = EffectSchema.Struct({
  number: countedNumber,
  title: EffectSchema.String,
  /** A state this build does not know reads as open, one still under way. */
  state: literalsReadingUnknown(Object.values(PULL_REQUEST_STATE), PULL_REQUEST_STATE.OPEN),
  /** A summary this build does not know reads as none run, which claims nothing of the checks. */
  checks: literalsReadingUnknown(Object.values(CHECK_SUMMARY), CHECK_SUMMARY.NONE),
  additions: countedNumber,
  deletions: countedNumber,
  /** Its page on GitHub, which the hover card opens; absent from a service before it was sent. */
  url: EffectSchema.optionalKey(EffectSchema.String),
  /** The newest of the task's agents that opened it, whose Pull request tab a press on it opens; absent from a service before it was sent. */
  agentId: EffectSchema.optionalKey(wireUuidSchema),
  /** True where it is open and GitHub holds it in its base's merge queue; absent otherwise, and from a service before it was sent. */
  queued: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  /** The login of who opened it, their avatar, and whether they are an App's bot, which the hover card names; absent where GitHub named no one, and from a service before it was sent. */
  author: EffectSchema.optionalKey(EffectSchema.String),
  authorAvatarUrl: EffectSchema.optionalKey(EffectSchema.String),
  authorBot: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type TaskPullRequestLine = typeof taskPullRequestLineSchema.Type;

/** Every pull request of one plan, uncapped, those still open first and the newest agent's first within each: what every reader of a task's pull requests reads. */
export const taskPullRequestsSchema = EffectSchema.Struct({
  taskId: EffectSchema.String,
  pullRequests: EffectSchema.Array(taskPullRequestLineSchema),
});

export type TaskPullRequests = typeof taskPullRequestsSchema.Type;

/**
 * The pull request one agent opened, as its row keeps what the service last
 * read of it on GitHub, the agent archived or not, and the task it stands
 * on: what a task's or an agent's own tabs and summary offer the agent's
 * Changes by.
 */
export const listedPullRequestSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  /** The task the agent stands on. */
  taskId: EffectSchema.String,
  pullRequest: agentPullRequestSchema,
});

export type ListedPullRequest = typeof listedPullRequestSchema.Type;

/**
 * The reader's own pin of one agent (`agent_pin`), as a plan's is: the
 * agent, the plan it stands on, null for an agent on none, as a Manager is,
 * when they pinned it, and where they dragged it in the sidebar's Pinned
 * section (`pin-order.ts`), absent while it stands by `pinnedAt`.
 */
export const taskAgentPinSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
  pinnedAt: countedNumber,
  pinPosition: EffectSchema.optionalKey(EffectSchema.String),
});

export type TaskAgentPin = typeof taskAgentPinSchema.Type;

/**
 * What a task's coding agents are doing and what they published, counted:
 * how many agents it has, how many of them are at work and how many failed,
 * and how many pull requests they opened, each counted once by its page. The
 * agents and pull requests themselves are read from the list the window
 * follows live (`tasks-view.ts`'s `taskAgents` and `taskPullRequests`),
 * every one of them, so no reader sees only some.
 */
const taskAgentsSummarySchema = EffectSchema.Struct({
  total: countedNumber,
  /** The agents starting or running now. */
  working: countedNumber,
  /** The agents whose run failed with no agent started on the task since, the archived left out. Absent from a service before it. */
  failed: EffectSchema.optionalKey(countedNumber),
  /**
   * Epoch milliseconds the plan's agents last did something settled, every
   * agent's counted and not only those named: one started, or one's turn
   * ended. A turn's start is none, so it holds still while a turn runs.
   * Absent from a service before it.
   */
  activityAt: EffectSchema.optionalKey(countedNumber),
  pullRequestTotal: countedNumber,
});

export type TaskAgentsSummary = typeof taskAgentsSummarySchema.Type;

/**
 * A task's agents in brief as the held list (GET) answers them: the counts,
 * and beside them, kept for released clients (`RELEASED_CLIENT_TASK_LINES`),
 * the few agents and pull requests a row of theirs names, those at work
 * first and the open pull requests first.
 */
const heldTaskAgentsSummarySchema = EffectSchema.Struct({
  ...taskAgentsSummarySchema.fields,
  agents: EffectSchema.Array(taskAgentLineSchema).check(
    EffectSchema.isMaxLength(RELEASED_CLIENT_TASK_LINES),
  ),
  pullRequests: EffectSchema.Array(taskPullRequestLineSchema).check(
    EffectSchema.isMaxLength(RELEASED_CLIENT_TASK_LINES),
  ),
});

/**
 * One row of the task list: everything but the document, and what its
 * coding agents are doing, which only the list answers, and only for a task
 * with an agent.
 */
export const taskSummarySchema = EffectSchema.Struct({
  ...taskSummaryFields,
  agents: EffectSchema.optionalKey(taskAgentsSummarySchema),
});

export type TaskSummary = typeof taskSummarySchema.Type;

/** One row of the held list (GET), its agents in brief with the lines kept for released clients (`heldTaskAgentsSummarySchema`). */
const heldTaskSummarySchema = EffectSchema.Struct({
  ...taskSummaryFields,
  agents: EffectSchema.optionalKey(heldTaskAgentsSummarySchema),
});

export type HeldTaskSummary = typeof heldTaskSummarySchema.Type;

/** The most saves by coding agents a task answers, newest last; the same bound the service keeps. */
const MAX_AGENT_EDITS = 50;

/** One save a coding agent made on the task, as the window reads it: the agent, how it is named now, and when. */
const agentEditLineSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  /** The agent as its row names it now: its title where it has one, else its model. */
  label: trimmedText(TASK_BOUNDS.MAX_NAME_CHARS),
  /** Epoch milliseconds of the save. */
  at: countedNumber,
});

/**
 * The member a revision names: the developer whose edit or restore it is, by
 * their account's id and the name it holds now, a member who has since left
 * the workspace among them.
 * The window calls the member You only where the id is its own account's.
 */
const descriptionEditorSchema = memberRefSchema;

export type DescriptionEditor = typeof descriptionEditorSchema.Type;

/** The newest revision of a description, as its "Edited by" line reads it, and as a conflict over the developer's edit names who wrote the text it met. */
export const descriptionLastEditSchema = EffectSchema.Struct({
  /** A writer this build does not know reads as one nobody can be named for. */
  actor: literalsReadingUnknown(Object.values(DESCRIPTION_ACTOR), DESCRIPTION_ACTOR.EARLIER),
  /** The member who wrote it; absent for a coding agent's, for one nobody can be named for, and from a service before writers were kept. */
  by: EffectSchema.optionalKey(descriptionEditorSchema),
  /** The coding agent as its row names it now; present only where a coding agent wrote it. */
  label: EffectSchema.optionalKey(trimmedText(TASK_BOUNDS.MAX_NAME_CHARS)),
  /** The coding agent that wrote it, which the window finds among the task's agents; absent for any other writer and from a service before it. */
  agentId: EffectSchema.optionalKey(wireUuidSchema),
  /** Epoch milliseconds of the revision's latest save. */
  at: countedNumber,
  /** Always false, since the app takes no calls; a released desktop still requires it. */
  duringCall: EffectSchema.Boolean,
});

export type DescriptionLastEdit = typeof descriptionLastEditSchema.Type;

/** Bounds on the sections of a description that is one document, as the window reads who last changed each. */
export const DESCRIPTION_SECTION_BOUNDS = {
  /** The most characters of a heading a section is known by; a longer heading is known by its first this many. */
  MAX_HEADING_CHARS: 1_000,
  /** The most sections a description names a last save for. */
  MAX_SECTIONS: 500,
} as const;

/**
 * The revision that last changed one section of a description that is one document,
 * as the section's "Edited by" line reads it: the section is known by its
 * heading's words, and a heading renamed with nothing beneath it changed
 * keeps the revision that last changed them.
 */
const descriptionSectionEditSchema = EffectSchema.Struct({
  section: EffectSchema.String.check(
    EffectSchema.isMaxLength(DESCRIPTION_SECTION_BOUNDS.MAX_HEADING_CHARS),
  ),
  ...descriptionLastEditSchema.fields,
});

export type DescriptionSectionEdit = typeof descriptionSectionEditSchema.Type;

/** One task with its saved description, its newest revision, who last changed each section, and the saves coding agents made on it, oldest first; its blocks are its summary's. */
export const taskSchema = EffectSchema.Struct({
  ...taskSummaryFields,
  description: descriptionSchema,
  /** The media type of each picture, video, or file the description keeps, by its id, so a reader draws each by its kind before its bytes arrive; absent where it keeps none, and from a service before it. */
  fileTypes: EffectSchema.optionalKey(
    EffectSchema.Record(EffectSchema.String, EffectSchema.String),
  ),
  /** Optional on the wire so a task from a service without the journal still reads; none is no edits. */
  agentEdits: EffectSchema.optionalKey(
    EffectSchema.Array(agentEditLineSchema).check(EffectSchema.isMaxLength(MAX_AGENT_EDITS)),
  ),
  /** Absent for a task nobody has written since history began, and from a service before it. */
  lastEdit: EffectSchema.optionalKey(descriptionLastEditSchema),
  /** The save that last changed each section, for the sections a save has changed; absent from a service before documents. */
  sectionEdits: EffectSchema.optionalKey(
    EffectSchema.Array(descriptionSectionEditSchema).check(
      EffectSchema.isMaxLength(DESCRIPTION_SECTION_BOUNDS.MAX_SECTIONS),
    ),
  ),
});

export type Task = typeof taskSchema.Type;

/**
 * The plan list as the window draws it from the rows it follows live
 * (`task-list-live.ts`): every plan the account reaches, newest started
 * first, each with its agents counted.
 */
const taskListAnswerSchema = EffectSchema.Struct({
  tasks: EffectSchema.Array(taskSummarySchema),
});

export type TaskListAnswer = typeof taskListAnswerSchema.Type;

/**
 * The plan list (GET): every plan the account owns, newest started first,
 * each with its agents in brief and the lines a released client requires
 * (`heldTaskSummarySchema`). Every agent stands on a task, so it carries no
 * `planlessAgents`, which a released desktop reads as optional.
 */
export const heldTaskListAnswerSchema = EffectSchema.Struct({
  tasks: EffectSchema.Array(heldTaskSummarySchema),
});

export type HeldTaskListAnswer = typeof heldTaskListAnswerSchema.Type;

/**
 * Another member added as a follower of a task (POST), as the mention dock
 * row's Add asks it: by their account's id, a member of the task's
 * workspace, who follows with their machines off until they switch them on.
 */
export const taskFollowerAddRequestSchema = EffectSchema.Struct({
  userId: taskAssigneeIdSchema,
});

/** The account's own switch (PUT): whether the task's agents may use its machines. */
export const taskFollowerMachinesRequestSchema = EffectSchema.Struct({
  machines: EffectSchema.Boolean,
});

/**
 * The id of the transaction a write committed in, as Postgres counts it, in
 * decimal: present where the write changed a row, so the desktop following
 * the task list waits for it to arrive before it confirms the write, and
 * absent where nothing changed, as Neon's mutations guide says.
 */
export const taskTxidSchema = EffectSchema.String.check(EffectSchema.isPattern(/^[0-9]+$/u));

/**
 * A task's followers as a follow, an unfollow, an add, or a switch leaves
 * them, the earliest to follow first, and the transaction the write
 * committed in, which a reader following the task list waits for before it
 * confirms the write; none where nothing changed.
 */
export const taskFollowersAnswerSchema = EffectSchema.Struct({
  taskId: wireUuidSchema,
  followers: EffectSchema.Array(taskFollowerSchema),
  txid: EffectSchema.optionalKey(taskTxidSchema),
});

export type TaskFollowersAnswer = typeof taskFollowersAnswerSchema.Type;

/**
 * A started, opened, or changed task (POST, GET, PATCH), with its document
 * as saved, and the transaction a write committed in. An open also answers
 * the brief the developer started the task with, where they gave one, as
 * the member MCP server's `read_task` does; a write answers none.
 */
export const taskAnswerSchema = EffectSchema.Struct({
  task: taskSchema,
  txid: EffectSchema.optionalKey(taskTxidSchema),
  brief: EffectSchema.optionalKey(EffectSchema.String),
});

/**
 * A restored revision (POST): the plan as it now stands, and the id of the
 * transaction the restore's revision was written in, which a reader
 * following the history over Neon Realtime waits for; none where the
 * restore changed nothing.
 */
export const taskRestoreAnswerSchema = EffectSchema.Struct({
  ...taskAnswerSchema.fields,
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

/**
 * Why the agent a start asked for was not started beside the task it made,
 * in the service's own word, as the agent's Start would have refused it.
 * Note that it carries no `unreached`, because the start confirmed the
 * repository reachable as it made the task.
 */
/** Why the agent a start asked for was refused, when a plan's reached limit resets where that is why and the provider said, the provider whose credential is missing where that is why, and why the task's device would not take it where that is why. */
const taskAgentRefusalSchema = EffectSchema.Struct({
  error: EffectSchema.String,
  resetsAt: EffectSchema.optionalKey(EffectSchema.Number),
  /** A provider this build does not know reads as unsaid. */
  provider: optionalReadingUnknown(modelProviderSchema),
  /** Why the task's device would not take the agent, where that is why; a reason this build does not know reads as unsaid, the error alone saying it. */
  localAgentRefusal: optionalReadingUnknown(localAgentRefusalSchema),
  /** Why billing refused a cloud agent, and whether its starter manages billing, where that is why. */
  ...billingRequiredDataSchema.fields,
  /** A billing reason this build does not know reads as unsaid, the error alone saying it. */
  billingRefusal: optionalReadingUnknown(billingRequiredDataSchema.fields.billingRefusal.schema),
});

export type TaskAgentRefusal = typeof taskAgentRefusalSchema.Type;

/**
 * A started task (POST): the task, and, where the start asked for an agent,
 * the agent started on it, or, the task made all the same, why the agent
 * was refused. A retry carrying the agent's key again answers the task and
 * the agent the first start made, and starts neither again.
 */
export const taskStartAnswerSchema = EffectSchema.Struct({
  task: taskSchema,
  agent: EffectSchema.optionalKey(agentSummarySchema),
  agentRefusal: EffectSchema.optionalKey(taskAgentRefusalSchema),
  txid: EffectSchema.optionalKey(taskTxidSchema),
});

export type TaskStartAnswer = typeof taskStartAnswerSchema.Type;

/** The task a link names by its workspace and its number (GET), by its id, which every other read names it by. */
export const taskFoundAnswerSchema = EffectSchema.Struct({ taskId: EffectSchema.String });

/** A deleted task (DELETE): its row, its description, and its association are gone. */
export const taskDeleteAnswerSchema = EffectSchema.Struct({
  deleted: EffectSchema.Literal(true),
  txid: EffectSchema.optionalKey(taskTxidSchema),
});

/** How a coding agent whose row is gone is named: a discarded start, or a row from before the journal. */
export const UNKNOWN_AGENT_LABEL = "an agent";

/** How a description's history is read: the newest revisions first, a page at a time. */
export const DESCRIPTION_HISTORY_BOUNDS = {
  /** The most revisions one read of the history carries. */
  PAGE: 50,
} as const;

/** A revision's number within its description, from one. */
export const descriptionRevisionSeqSchema = EffectSchema.Int.check(
  EffectSchema.isGreaterThanOrEqualTo(1),
);

/**
 * One revision as the version history lists it: its number, who wrote it and
 * when it last moved, the coding agent that wrote it where one did, when it began, how many changes its saves made, and, for the developer's restore
 * of an earlier revision, which one it brought back and that revision's
 * latest save.
 */
export const descriptionRevisionLineSchema = EffectSchema.Struct({
  seq: descriptionRevisionSeqSchema,
  lastEdit: descriptionLastEditSchema,
  /** The coding agent that wrote it; absent for any other writer, once the agent's row is gone, and from a service before it. */
  agentId: EffectSchema.optionalKey(wireUuidSchema),
  /** Epoch milliseconds of the revision's first save. */
  startedAt: countedNumber,
  changes: countedNumber,
  restoredFrom: EffectSchema.optionalKey(
    EffectSchema.Struct({ seq: descriptionRevisionSeqSchema, at: countedNumber }),
  ),
});

export type DescriptionRevisionLine = typeof descriptionRevisionLineSchema.Type;

/**
 * A page of a description's history (GET `/api/tasks/{id}/description/revisions`), the newest
 * first, before the revision the `before` query names where it names one;
 * `earlier` is what the next older page is read before, absent on the oldest.
 */
export const descriptionRevisionsAnswerSchema = EffectSchema.Struct({
  revisions: EffectSchema.Array(descriptionRevisionLineSchema).check(
    EffectSchema.isMaxLength(DESCRIPTION_HISTORY_BOUNDS.PAGE),
  ),
  earlier: EffectSchema.optionalKey(descriptionRevisionSeqSchema),
});

export type DescriptionRevisionsAnswer = typeof descriptionRevisionsAnswerSchema.Type;

/**
 * One revision's content (GET `/api/tasks/{id}/description/revisions/{seq}`): the description
 * as it stood after the revision and as it stood before it, null for the
 * first, each formatted under the task's name as it stands now, so a rename
 * since is no difference between them.
 */
export const descriptionRevisionAnswerSchema = EffectSchema.Struct({
  revision: EffectSchema.Struct({
    seq: descriptionRevisionSeqSchema,
    description: descriptionSchema,
    previous: EffectSchema.NullOr(descriptionSchema),
  }),
});

export type DescriptionRevisionAnswer = typeof descriptionRevisionAnswerSchema.Type;

/** The most lines one code reference points at; a reference is a passage, not a file. */
const CODE_REF_MAX_LINES = 200;

/** The most characters of a path one code reference names: macOS's own bound. */
export const CODE_PATH_MAX_CHARS = 1_024;

/** A line of a file, counted from one. */
export const codeLineSchema = EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1));

/** Whether a reference names both of its lines or neither, in order and within the bound. */
function codeRangeIsReadable(ref: { startLine?: number; endLine?: number }): boolean {
  if (ref.startLine === undefined || ref.endLine === undefined) {
    return ref.startLine === ref.endLine;
  }

  return ref.endLine >= ref.startLine && ref.endLine - ref.startLine < CODE_REF_MAX_LINES;
}

/**
 * A place in the task's repository: a file, named relative to the checkout
 * root, and the lines pointed at, or the file whole with none.
 */
const codeRefSchema = EffectSchema.Struct({
  path: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS),
  ),
  startLine: EffectSchema.optionalKey(codeLineSchema),
  endLine: EffectSchema.optionalKey(codeLineSchema),
}).check(EffectSchema.makeFilter(codeRangeIsReadable));

export type CodeRef = typeof codeRefSchema.Type;

/** A file kept secret, refused wherever it sits in the repository: a `.env` file, or one whose name starts with `.env`. */
const SECRET_FILE = /(^|\/)\.env[^/]*$/u;

/** Whether a path names a secret file, which no reader reads, the service's or the window's asking. */
export function isSecretFile(path: string): boolean {
  return SECRET_FILE.test(path);
}

export const TASK_FILE_BOUNDS = {
  /** The most lines one read of a file for the File tab carries; a longer file is read a window at a time as it is scrolled. */
  WINDOW_LINES: 500,
  /** The most characters of one line that travel; a longer line is cut there. */
  MAX_LINE_CHARS: 400,
  /** The longest text a raw read carries: the service reads a file of a megabyte at most, and its text, a character to a byte at least, is no longer. */
  MAX_TEXT_CHARS: 1024 * 1024,
} as const;

/**
 * Why a file of the task's repository was not read for the File tab, or a
 * folder not listed for its tree: a secret file, no regular file (or no
 * folder) at the path, a file too large or not text,
 * a task with no repository, a repository our GitHub App does not
 * reach for the account, or GitHub not answering just now.
 */
export const TASK_FILE_REFUSAL = {
  SECRET: "secret",
  MISSING: "missing",
  NOT_TEXT: "not-text",
  NO_REPOSITORY: "no-repository",
  NOT_REACHABLE: "not-reachable",
  UNAVAILABLE: "unavailable",
} as const;

export type TaskFileRefusal = (typeof TASK_FILE_REFUSAL)[keyof typeof TASK_FILE_REFUSAL];

/** Whether a window names its lines in order and within the bound. */
function fileWindowIsReadable(window: { firstLine: number; lastLine: number }): boolean {
  return (
    window.lastLine >= window.firstLine &&
    window.lastLine - window.firstLine < TASK_FILE_BOUNDS.WINDOW_LINES
  );
}

/**
 * One window of a file of the task's repository, as the File tab asks it
 * (GET `/api/tasks/{id}/file`): the path, and its first and last line; or,
 * with `raw`, the file's whole text, its lines uncut, as a copy or a
 * download of the file asks it, the window then standing for nothing. With
 * `ref`, the file is read as it stood at that commit, as an inbox item's
 * code reference pins it, rather than at the default branch's head.
 */
export const taskFileRequestSchema = EffectSchema.Struct({
  path: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS),
  ),
  firstLine: codeLineSchema,
  lastLine: codeLineSchema,
  raw: EffectSchema.optionalKey(EffectSchema.Boolean),
  ref: EffectSchema.optionalKey(commitShaSchema),
}).check(EffectSchema.makeFilter(fileWindowIsReadable));

export type TaskFileRequest = typeof taskFileRequestSchema.Type;

/**
 * A window of a file of the task's repository as it stands now on its
 * default branch, or at the commit the request pinned, read through our
 * GitHub App: the path, the repository and the branch or commit read,
 * the commit the lines were read at where GitHub named one, the line the first carried line is, how
 * many lines the whole file has, and the lines, each cut to the bound. A
 * window past the file's end carries no lines.
 */
export const taskFileWindowSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  repository: githubRepositoryFullNameSchema,
  branch: EffectSchema.String,
  commit: EffectSchema.optionalKey(commitShaSchema),
  firstLine: codeLineSchema,
  lineCount: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(1)),
  lines: EffectSchema.Array(
    EffectSchema.String.check(EffectSchema.isMaxLength(TASK_FILE_BOUNDS.MAX_LINE_CHARS)),
  ).check(EffectSchema.isMaxLength(TASK_FILE_BOUNDS.WINDOW_LINES)),
});

/**
 * Why the File tab's file is not shown, and, where GitHub found nothing at
 * the path, the branch it was read on: a link to the file may have come
 * from an agent's checkout, which may hold a file that branch does not.
 */
export const taskFileRefusalSchema = EffectSchema.Struct({
  /** A refusal this build does not know reads as GitHub not answering, which a read may pass again. */
  refusal: literalsReadingUnknown(Object.values(TASK_FILE_REFUSAL), TASK_FILE_REFUSAL.UNAVAILABLE),
  branch: EffectSchema.optionalKey(EffectSchema.String),
});

/** A file of the task's repository read raw: the path, the repository and the branch read, and the whole text as the file holds it. */
export const taskFileTextSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  repository: githubRepositoryFullNameSchema,
  branch: EffectSchema.String,
  text: EffectSchema.String.check(EffectSchema.isMaxLength(TASK_FILE_BOUNDS.MAX_TEXT_CHARS)),
});

/** The File tab's read answered: the window, the whole text where it was read raw, or why the file is not shown. */
export const taskFileAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ file: taskFileWindowSchema }),
  EffectSchema.Struct({ text: taskFileTextSchema }),
  taskFileRefusalSchema,
]);

export type TaskFileAnswer = typeof taskFileAnswerSchema.Type;

/** What an entry of a folder of the task's repository is, as the File tab's tree draws it: a folder opens into its own entries, and anything else is a file, read as a File tab reads one. */
export const TASK_TREE_ENTRY = {
  FILE: "file",
  FOLDER: "folder",
} as const;

export const TASK_TREE_BOUNDS = {
  /** The most entries one folder's listing carries; a folder holding more is listed to here and says it was cut. */
  MAX_ENTRIES: 5_000,
  /** The most entries a listing of everything under a folder carries, which the tree's search reads; one holding more is listed to here and says it was cut. */
  MAX_RECURSIVE_ENTRIES: 50_000,
} as const;

/**
 * One folder of the task's repository, as the File tab's tree asks it (GET
 * `/api/tasks/{id}/tree`): its path from the repository's root, empty for
 * the root itself, and whether everything under it is asked, every entry
 * then named by its path from the folder, as the tree's search reads the
 * whole repository in one listing.
 */
export const taskTreeRequestSchema = EffectSchema.Struct({
  path: EffectSchema.String.check(EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS)),
  recursive: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type TaskTreeRequest = typeof taskTreeRequestSchema.Type;

/** One entry of a folder: its name within the folder, its path from the folder in a recursive listing, and whether it is a folder or a file. */
const taskTreeEntrySchema = EffectSchema.Struct({
  name: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS),
  ),
  /** A kind this build does not know reads as a file, as anything but a folder is. */
  kind: literalsReadingUnknown(Object.values(TASK_TREE_ENTRY), TASK_TREE_ENTRY.FILE),
});

export type TaskTreeEntry = typeof taskTreeEntrySchema.Type;

/**
 * A folder of the task's repository as it stands now on the branch the
 * File tab reads its files on, through our GitHub App: the path, the
 * repository and the branch read, its entries in GitHub's order, and
 * whether there were more than one listing carries. A secret file is
 * listed by name like any other, since it is its contents that are never
 * read.
 */
export const taskTreeFolderSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  repository: githubRepositoryFullNameSchema,
  branch: EffectSchema.String,
  entries: EffectSchema.Array(taskTreeEntrySchema).check(
    EffectSchema.isMaxLength(TASK_TREE_BOUNDS.MAX_RECURSIVE_ENTRIES),
  ),
  truncated: EffectSchema.Boolean,
});

/** The tree's read of one folder answered: its listing, or why it is not listed, in the File tab's own refusals. */
export const taskTreeAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ folder: taskTreeFolderSchema }),
  taskFileRefusalSchema,
]);

export type TaskTreeAnswer = typeof taskTreeAnswerSchema.Type;

export const TASK_SKILL_BOUNDS = {
  /** The most skills one read carries, which is as many as the service reads of a repository. */
  MAX_SKILLS: 64,
  /** The Agent Skills convention's bound on a skill's name. */
  MAX_NAME_CHARS: 64,
  /** The convention's bound on a description, past which the service cuts it. */
  MAX_DESCRIPTION_CHARS: 1024,
} as const;

/**
 * Where a skill the `/` list offers comes from: the task's repository, as
 * GitHub holds it, or a skill a member installed into the app for the whole
 * workspace or for themselves alone (`installed-skill-wire.ts`). Where two
 * share a name the earlier one here is offered and the later one is not,
 * as an agent's session merges them.
 */
export const TASK_SKILL_SOURCE = {
  REPOSITORY: "repository",
  WORKSPACE: "workspace",
  PERSONAL: "personal",
} as const;

export type TaskSkillSource = (typeof TASK_SKILL_SOURCE)[keyof typeof TASK_SKILL_SOURCE];

/**
 * One skill a developer may choose by name: the name an agent loads it by,
 * the description a model routes on, where it comes from, and, for one of
 * the repository's, its `SKILL.md`, named from the repository's root, which
 * the File tab opens. An installed skill names no file, since its files are
 * the service's rather than the repository's.
 */
const taskSkillSchema = EffectSchema.Struct({
  name: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(TASK_SKILL_BOUNDS.MAX_NAME_CHARS),
  ),
  description: EffectSchema.String.check(
    EffectSchema.isMaxLength(TASK_SKILL_BOUNDS.MAX_DESCRIPTION_CHARS),
  ),
  source: itemKind(EffectSchema.Literals(Object.values(TASK_SKILL_SOURCE))),
  path: EffectSchema.optionalKey(
    EffectSchema.String.check(
      EffectSchema.isNonEmpty(),
      EffectSchema.isMaxLength(CODE_PATH_MAX_CHARS),
    ),
  ),
});

/**
 * The skills a developer may choose of a task (GET `/api/tasks/{id}/skills`)
 * or of a workspace's repository (GET `/api/github/repositories/skills`):
 * the repository and the branch read, null where there is no repository,
 * and the skills, the repository's as they stand now on its default branch,
 * read through our GitHub App, then the member's enabled installed
 * skills, the workspace's and then their own, each source in name order and
 * a name an earlier source holds left out. A skill its `SKILL.md` says the
 * model alone loads is not one of them.
 */
export const taskSkillsSchema = EffectSchema.Struct({
  repository: EffectSchema.NullOr(githubRepositoryFullNameSchema),
  branch: EffectSchema.NullOr(EffectSchema.String),
  /** A skill from a source this build does not know is left out, since it could not say whose it is. */
  skills: arrayReadingKnown(taskSkillSchema).check(
    EffectSchema.isMaxLength(TASK_SKILL_BOUNDS.MAX_SKILLS),
  ),
});

type TaskSkills = typeof taskSkillsSchema.Type;

/**
 * The query a skills read carries to ask for the member's installed skills
 * beside the repository's (`installed=1`). A desktop from before installed
 * skills sends none and reads every skill as naming its file and every
 * answer as naming its repository, so without it the service answers the
 * repository's skills alone, and a task with no repository as refused.
 */
export const TASK_SKILLS_INSTALLED = "1";

export const taskSkillsQueryFields = {
  installed: EffectSchema.optionalKey(EffectSchema.Literal(TASK_SKILLS_INSTALLED)),
};

export type TaskSkill = TaskSkills["skills"][number];

/** The read of the skills answered: the skills, or why the repository's are not read, in the File tab's own refusals. */
export const taskSkillsAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ skills: taskSkillsSchema }),
  taskFileRefusalSchema,
]);

export type TaskSkillsAnswer = typeof taskSkillsAnswerSchema.Type;

/** Where a read of a description's history or of one of its versions stands. */
export const HISTORY_READ = {
  READING: "reading",
  READY: "ready",
  FAILED: "failed",
} as const;

/** The root of a version's read key, which a window lets go of with the account. */
export const TASK_REVISION_KEY_ROOT = "task-revision";

/**
 * The key one description version's read is held under. A version never
 * changes, but its content is formatted under the task's name and a save moves
 * the plan it is drawn against, so the plan's last edit and its name are in the
 * key, and a rename or an edit reads the version drawn again.
 */
export function taskRevisionKey(
  taskId: string | undefined,
  seq: number | undefined,
  editedAt: number | undefined,
  name: string | undefined,
) {
  return [TASK_REVISION_KEY_ROOT, taskId, seq, editedAt ?? null, name ?? null] as const;
}
