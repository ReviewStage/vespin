import { AGENT_KIND, AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import {
  type DescriptionAgentEdit,
  descriptionAgentEditSchema,
} from "@repo/features/description-notes";
import type { DescriptionSectionWriter } from "@repo/features/description-sections";
import { DEVICE_KIND } from "@repo/features/device-agent-wire";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  sameRepository,
} from "@repo/features/github-repositories-wire";
import { managerFaceSchema } from "@repo/features/manager-face";
import { agentName } from "@repo/features/model-label";
import { READ_MARK, type ReadMark } from "@repo/features/read-mark";
import {
  DESCRIPTION_ACTOR,
  type DescriptionLastEdit,
  type DescriptionSectionEdit,
  isTaskSettled,
  TASK_BLOCK_RELATION,
  TASK_MODE,
  TASK_PRIORITY,
  TASK_STATUS,
  type Task,
  type TaskManagerRef,
  type TaskMode,
  type TaskOrigin,
  type TaskPriority,
  type TaskRunsOn,
  type TaskStatus,
  type TaskSummary,
  taskModeSchema,
  taskPrioritySchema,
  taskStatusSchema,
  UNKNOWN_AGENT_LABEL,
  UNTITLED_TASK_NAME,
} from "@repo/features/task-wire";
import { and, desc, eq, gte, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  queryBuilder,
  readConcurrency,
  type StoreFailure,
} from "../core/query.js";
import { CURRENT_TXID, TxidRowSchema } from "../core/txid.js";
import { agentTable, type StoredArchive } from "../schemas/agent.js";
import { attachment } from "../schemas/attachment.js";
import { inboxItem } from "../schemas/inbox.js";
import { conversations } from "../schemas/storage.js";
import { task, taskNumberCounter } from "../schemas/task.js";
import { taskPin } from "../schemas/task-pin.js";
import { taskRead } from "../schemas/task-read.js";
import { taskSectionEntry } from "../schemas/task-section.js";
import { agentAutomationNameSql } from "./agent-name.js";
import { ArchivedByColumnSchema, InstantColumnSchema } from "./columns.js";
import { deleteConversations } from "./conversation-delete.js";
import { readDescriptionFileTypes } from "./description-attachments.js";
import { readLastEdit, readSectionWriters } from "./description-revisions.js";
import { type Device, devicesNamed } from "./device-store.js";
import { settleAgentInboxItems, settleTaskInboxItems } from "./inbox-settle.js";
import { taskMadeByRun } from "./run-tasks.js";
import {
  leaveTaskBlocks,
  lockTasksForBlocks,
  readTaskBlocks,
  taskBlockedFor,
  taskBlockIdsFor,
} from "./task-block-store.js";
import { followReassignedTask, followStartedTask } from "./task-follower-store.js";
import { forwardTaskNumber } from "./task-number-store.js";
import {
  agentReachableBy,
  isWorkspaceMember,
  reachableTask,
  readAccountNames,
  taskReachableBy,
} from "./workspace-store.js";

/**
 * task-store.ts -- the named tasks of an account's workspaces, and the one document each holds.
 *
 * A task is read and written by every member of the workspace it names,
 * whichever of them started it. Every statement here names the account it
 * runs for beside the task and gates on that account's membership
 * (`workspace-store.ts`), so a task of a workspace the account is not in
 * reads, saves, changes, and deletes exactly as an id that names nothing: as
 * no plan. A pin is the reading member's
 * own (`task-pin.ts`), so a plan of a shared workspace one member pinned
 * reads pinned for them alone, on every Mac they sign in on. A plan's repository is kept here as
 * handed and confirmed nowhere here: whether the account reaches it through
 * our GitHub App is the route's to settle before it calls, on the
 * service that reads GitHub (`github/github-app.ts`), and so is whether the
 * account is a member of the workspace a task starts in. A save is one `update` over the row that
 * stands and never an insert, so a task deleted before a save lands stays
 * deleted, and a save that fails leaves the document as it was. A task's
 * coding agents' conversations go with the task: deleting the task deletes
 * them in the same transaction, their words with them. Every function is an effect over the ambient `SqlClient` and names
 * no database of its own.
 */

export type TaskStoreFailure = StoreFailure;

/** What a task store operation answers: an effect over the ambient client, composed into whatever called it. */
export type TaskStoreEffect<A> = Effect.Effect<A, TaskStoreFailure, DatabaseServices>;

/** The member a task was to be assigned to is no member of its workspace, or of the one it moves to; nothing was written. */
export class TaskAssigneeNotMember extends Data.TaggedError("TaskAssigneeNotMember") {}

/**
 * The Manager a task was to be put under is none the write admits: no
 * unarchived Manager on no task of the task's workspace, or of the one it
 * moves to; nothing was written.
 */
export class TaskManagerRefused extends Data.TaggedError("TaskManagerRefused") {}

/** The change named another repository for a task that has a parent or children, which work in their tree's repository; nothing was written. */
export class TaskTreeRepositoryLocked extends Data.TaggedError("TaskTreeRepositoryLocked") {}

/** The parent named is none the account reaches in the child's workspace; nothing was written. */
export class TaskParentUnreached extends Data.TaggedError("TaskParentUnreached") {}

/** The child and the parent named work in two repositories, where a child always works in its parent's; nothing was written. */
export class TaskParentRepositoryDiffers extends Data.TaggedError("TaskParentRepositoryDiffers")<{
  /** The parent's repository, which the child does not hold. */
  readonly repository: string | null;
}> {}

/** The parent named is the task itself or one of its descendants, under which the task would descend from itself; nothing was written. */
export class TaskParentCycle extends Data.TaggedError("TaskParentCycle") {}

/**
 * A start named an id a task the account does not reach stands under:
 * another account's, or one the account made and reaches no more. Nothing
 * was written, and it carries nothing of that task, so a caller refuses the
 * start as it refuses any other.
 */
export class TaskIdTaken extends Data.TaggedError("TaskIdTaken") {}

/** A coding agent stands at work that a delete was not told was stopped: one started on the task, or handed a message, while it or the others were stopped. */
export class TaskAgentUnstopped extends Data.TaggedError("TaskAgentUnstopped") {}

/** What a delete tells it of the task's agents: the ones it stopped or found stopped, and, where it stopped none itself, how it reads them stopped under their locks. */
export interface TaskDeleteGuard<R = never> {
  /** The agents the caller stopped, or read as stopped; any other standing refuses the delete. */
  readonly stoppedAgentIds: ReadonlySet<string>;
  /** Left out where the caller stopped each agent itself and retired their sessions before. */
  readonly standing?: TaskStandingGuard<R>;
}

/** How a delete that stopped no agent itself reads every agent of the task under their conversations' locks, and what it runs there before anything is deleted. */
export interface TaskStandingGuard<R> {
  /** Whether they all stand stopped; false refuses the delete, nothing run. */
  readonly standsStopped: (
    agents: readonly TaskStandingAgent[],
  ) => Effect.Effect<boolean, StoreFailure, R>;
  /** Run under those locks once they read stopped, given every agent's conversation. */
  readonly beforeDelete: (
    conversationIds: readonly string[],
  ) => Effect.Effect<void, StoreFailure, R>;
}

/**
 * What a change that moves a task runs first: given the repository the row
 * names under its lock, the caller's confirmation that the workspace it moves
 * to reaches it, so a repository changed while the move was asked cannot
 * ride into a workspace that does not reach it. Its failure leaves the task
 * unchanged.
 */
export type TaskMoveGuard<E, R> = (repository: string | null) => Effect.Effect<void, E, R>;

/** One of the task's standing agents as a turn's end reads it, under its conversation's lock. */
export type TaskStandingAgent = typeof TaskStandingAgentSchema.Type;

/**
 * Which of the task's standing agents stand idle, neither starting nor
 * running, read under their conversations' locks as a turn's end reads them:
 * their ids.
 */
type TaskIdleGuard<R> = (
  agents: readonly TaskStandingAgent[],
) => Effect.Effect<ReadonlySet<string>, StoreFailure, R>;

/** How a task moved to Done or Canceled archives its idle agents with it: as whom, and how it reads them idle. */
export interface TaskDoneArchive<R> {
  readonly archivedBy: StoredArchive;
  readonly idle: TaskIdleGuard<R>;
}

/** One agent a task's Done or Canceled archived with it: the member who started it, under whom its device lets it go, and its conversation, whose sandbox is stopped. */
export type TaskArchivedAgent = typeof TaskArchivedAgentSchema.Type;

/** One save a coding agent made, with the agent named as its row names it now. */
export interface LabeledAgentEdit extends DescriptionAgentEdit {
  readonly label: string;
}

/** A task as the service holds it: what the window reads, its text, and the saves coding agents made with their notes. */
export interface StoredTask {
  readonly task: Task;
  /** The account that started the task, the one that may move it to another workspace; null once that account is deleted, when no one may. */
  readonly ownerId: string | null;
  /** How the task's repository was reached as it was named: the workspace's GitHub App, or its owner's own token. */
  readonly githubAccess: GitHubAccess;
  /** The description's whole text. */
  readonly text: string;
  readonly agentEdits: readonly LabeledAgentEdit[];
  /** Whether the text was ever saved since the task started: false while nobody has written it. */
  readonly saved: boolean;
  /** Who last changed each section, by heading, as its revisions read (`readSectionWriters`). */
  readonly sectionWriters: readonly DescriptionSectionWriter[];
  /** The developer's own words about the task as they started it; nothing for a task started with none. */
  readonly brief: string | undefined;
}

/**
 * A plan to start: the workspace it starts in, its name where one is given,
 * and the repository it is about where one is chosen. A plan started with no
 * name, or a blank one, stands as `UNTITLED_TASK_NAME` until it is renamed. A brief is the developer's own words about the task, kept as
 * written; a blank one is none.
 */
export interface NewTask {
  readonly organizationId: string;
  readonly name?: string;
  readonly repository?: string | null;
  /** How the repository was reached as it was named; the App's where none is named. */
  readonly githubAccess?: GitHubAccess;
  readonly brief?: string;
  /** Where the task stands as it starts; to do where none is named. */
  readonly status?: TaskStatus;
  /** How much the task matters as it starts; unweighed where none is named. */
  readonly priority?: TaskPriority;
  /** The member the task is assigned to as it starts, who must be a member of its workspace; no one where none is named. */
  readonly assigneeId?: string;
  /** The Manager the task is under as it starts, an unarchived one of its workspace (`managerAdmitted`); none where none is named. */
  readonly managerAgentId?: string;
  /**
   * The Manager the task takes where it names none, its parent's, which it
   * goes without, rather than being refused, where the store admits it no
   * more, archived since; ignored beside `managerAgentId`.
   */
  readonly inheritedManagerAgentId?: string;
  /** Who made the task for its member, where they did not make it by hand: the brain on their call, or a coding agent by its id. */
  readonly origin?: TaskOrigin;
  /** The task it is a child of, which the caller confirmed it reaches in the same workspace, and whose repository it took; none for a task at the top. */
  readonly parentTaskId?: string;
  /** The description's text as it starts; empty where none is named. */
  readonly text?: string;
}

/**
 * What a change to a task names: a new name, a repository or null to clear
 * it, pinned or not, the workspace it moves to, where it stands, or any of
 * them at once. A move is its owner's alone, into a workspace they are a
 * member of, which the caller confirms first.
 */
export interface TaskChanges {
  readonly name?: string;
  readonly organizationId?: string;
  readonly repository?: string | null;
  /** How a repository the change names was reached, written with it; the App's where it names none. */
  readonly githubAccess?: GitHubAccess;
  readonly pinned?: boolean;
  /** Where the pin stands in the sidebar's Pinned section, which comes only with a pin. */
  readonly pinPosition?: string;
  /** What the change makes of the account's own read mark (`READ_MARK`). */
  readonly readMark?: ReadMark;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  /** The member the task is assigned to, who must be a member of its workspace, or of the one it moves to; null for no one. */
  readonly assigneeId?: string | null;
  /** The Manager the task is under, an unarchived one of its workspace, or of the one it moves to; null for none. */
  readonly managerAgentId?: string | null;
  /** False where a move into progress assigns no one the change does not name, as a tool's `update_task` asks; the app's own change leaves it out and assigns its mover. */
  readonly assignsMover?: boolean;
}

/** How a task's repository was reached, as a write takes it. */
const GitHubAccessSchema = Schema.Literals(Object.values(GITHUB_ACCESS));

/** Where an agent runs, as its row holds it. */
const MachineSchema = Schema.Literals(Object.values(AGENT_MACHINE));

/**
 * The column `column` names of the task's newest agent, any member's,
 * archived ones among them; null for a task with none. Note that a task
 * holds no place of its own, so this is what a released desktop is told the
 * task runs on (`runsOnOf`).
 */
function newestAgentColumn<T>(column: typeof agentTable.machine | typeof agentTable.deviceId) {
  const newest = queryBuilder
    .select({ value: column })
    .from(agentTable)
    .where(eq(agentTable.taskId, task.id))
    .orderBy(desc(agentTable.createdAt), desc(agentTable.id))
    .limit(1);

  return sql<T | null>`(${newest})`;
}

/** Who made a task, as its row holds it. */
const TaskCreatorActorSchema = Schema.Literals([
  DESCRIPTION_ACTOR.DEVELOPER,
  DESCRIPTION_ACTOR.AGENT,
]);

/**
 * The columns a line of the list reads: none of the document. Note that the
 * list projects these alone, because a migration that reshapes the document
 * lands before the build that reads the new shape is live, and a list that
 * decoded the document would then refuse every task rather than just the one
 * opened.
 */
const TASK_SUMMARY_COLUMNS = {
  id: task.id,
  userId: task.userId,
  organizationId: task.organizationId,
  name: task.name,
  number: task.number,
  status: task.status,
  priority: task.priority,
  assigneeId: task.assigneeId,
  managerAgentId: task.managerAgentId,
  creatorActor: task.creatorActor,
  creatorAgentId: task.creatorAgentId,
  repository: task.repository,
  githubAccess: task.githubAccess,
  machine: newestAgentColumn<AgentMachineKind>(agentTable.machine),
  deviceId: newestAgentColumn<string>(agentTable.deviceId),
  parentTaskId: task.parentTaskId,
  mode: task.mode,
  completedAt: task.completedAt,
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
};

/** The columns every other read and every `returning` projects, so a row decodes one way whatever wrote it. */
const TASK_COLUMNS = {
  ...TASK_SUMMARY_COLUMNS,
  agentEdits: task.agentEdits,
  description: task.description,
  brief: task.brief,
};

const TaskSummaryRowSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.NullOr(Schema.String),
  organizationId: Schema.String,
  name: Schema.String,
  number: Schema.Number,
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  assigneeId: Schema.NullOr(Schema.String),
  managerAgentId: Schema.NullOr(Schema.String),
  creatorActor: TaskCreatorActorSchema,
  creatorAgentId: Schema.NullOr(Schema.String),
  repository: Schema.NullOr(Schema.String),
  githubAccess: GitHubAccessSchema,
  /** Where the task's newest agent runs (`newestAgentColumn`); null for a task with none. */
  machine: Schema.NullOr(MachineSchema),
  deviceId: Schema.NullOr(Schema.String),
  parentTaskId: Schema.NullOr(Schema.String),
  mode: taskModeSchema,
  completedAt: Schema.NullOr(InstantColumnSchema),
  createdAt: InstantColumnSchema,
  updatedAt: InstantColumnSchema,
});

type TaskSummaryRow = typeof TaskSummaryRowSchema.Type;

/** The reader's own pin of a plan: when they pinned it, and where it stands once they dragged it; null where it stands by that instant. */
const ReaderPinSchema = Schema.Struct({
  pinnedAt: InstantColumnSchema,
  pinPosition: Schema.NullOr(Schema.String),
});

type ReaderPin = typeof ReaderPinSchema.Type;

/** The reader's own read mark of a plan: the instant they read it through, and whether they marked it unread. */
const ReaderMarkSchema = Schema.Struct({
  readThrough: InstantColumnSchema,
  markedUnread: Schema.Boolean,
});

type ReaderMark = typeof ReaderMarkSchema.Type;

/** A line of the list with the reader's own pin beside it; null where they hold none. */
const TaskListRowSchema = Schema.Struct({
  ...TaskSummaryRowSchema.fields,
  pinnedAt: Schema.NullOr(InstantColumnSchema),
  pinPosition: Schema.NullOr(Schema.String),
  ...ReaderMarkSchema.fields,
  blocked: Schema.Boolean,
  blockedBy: Schema.Array(Schema.String),
  blocks: Schema.Array(Schema.String),
  madeByRun: Schema.Boolean,
});

const TaskRowSchema = Schema.Struct({
  ...TaskSummaryRowSchema.fields,
  agentEdits: Schema.Array(descriptionAgentEditSchema),
  // Every task is one document since the backfill, so a row with none is the store breaking its own contract.
  description: Schema.String,
  brief: Schema.NullOr(Schema.String),
});

type TaskRow = typeof TaskRowSchema.Type;

const TaskKeySchema = Schema.Struct({ userId: Schema.String, taskId: Schema.String });

const TaskIdRowSchema = Schema.Struct({ id: Schema.String });

/** The reader's own pin of the plan the row names, as a join reads it. */
function readersPin(userId: string): SQL | undefined {
  return and(eq(taskPin.taskId, task.id), eq(taskPin.userId, userId));
}

/** The reader's own read mark of the plan the row names, as a join reads it. */
function readersMark(userId: string): SQL | undefined {
  return and(eq(taskRead.taskId, task.id), eq(taskRead.userId, userId));
}

/**
 * The reader's read mark as a read of the plan joined to it answers it: the
 * instant their own mark reads through, or, with none, the instant every
 * member read the plans that stood as marks moved to the service through, or
 * its start for a plan started since; and whether they marked it unread.
 */
const READER_MARK_COLUMNS = {
  readThrough: sql<Date>`coalesce(${taskRead.readThrough}, ${task.readThrough}, ${task.createdAt})`,
  markedUnread: sql<boolean>`coalesce(${taskRead.markedUnread}, false)`,
};

/** The reader's read mark of the plan, as `READER_MARK_COLUMNS` answers it; none where the plan is gone. */
const findMark = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: ReaderMarkSchema,
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select(READER_MARK_COLUMNS)
        .from(task)
        .leftJoin(taskRead, readersMark(userId))
        .where(eq(task.id, taskId))
        .limit(1),
    ),
});

/** The reader's own pin of the plan; none where they hold none. */
const findPin = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: ReaderPinSchema,
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ pinnedAt: taskPin.pinnedAt, pinPosition: taskPin.position })
        .from(taskPin)
        .where(and(eq(taskPin.userId, userId), eq(taskPin.taskId, taskId)))
        .limit(1),
    ),
});

/** The reader's pin of the plan, from now; one already standing keeps its instant. */
const insertPin = SqlSchema.findOneOption({
  Result: TxidRowSchema,
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String, now: Schema.Date }),
  execute: ({ userId, taskId, now }) =>
    Database.use((db) =>
      db
        .insert(taskPin)
        .values({ userId, taskId, pinnedAt: now })
        .onConflictDoNothing()
        .returning({ txid: CURRENT_TXID }),
    ),
});

/** The reader's pin of the plan at the position given, from now where it was not pinned; one already standing keeps its instant and moves. */
const placePin = SqlSchema.findOneOption({
  Result: TxidRowSchema,
  Request: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.String,
    position: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ userId, taskId, position, now }) =>
    Database.use((db) =>
      db
        .insert(taskPin)
        .values({ userId, taskId, position, pinnedAt: now })
        .onConflictDoUpdate({ target: [taskPin.userId, taskPin.taskId], set: { position } })
        .returning({ txid: CURRENT_TXID }),
    ),
});

/** The reader's pin of the plan taken away; every other member's stands. */
const removePin = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: TxidRowSchema,
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .delete(taskPin)
        .where(and(eq(taskPin.userId, userId), eq(taskPin.taskId, taskId)))
        .returning({ txid: CURRENT_TXID }),
    ),
});

/** The reader's read mark of the plan read through now, a mark by hand taken back. */
const markRead = SqlSchema.findOneOption({
  Result: TxidRowSchema,
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String, now: Schema.Date }),
  execute: ({ userId, taskId, now }) =>
    Database.use((db) =>
      db
        .insert(taskRead)
        .values({ userId, taskId, readThrough: now })
        .onConflictDoUpdate({
          target: [taskRead.userId, taskRead.taskId],
          set: { readThrough: now, markedUnread: false },
        })
        .returning({ txid: CURRENT_TXID }),
    ),
});

/** The reader's read mark of the plan read through now, a mark by hand left standing. */
const markSeen = SqlSchema.findOneOption({
  Result: TxidRowSchema,
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String, now: Schema.Date }),
  execute: ({ userId, taskId, now }) =>
    Database.use((db) =>
      db
        .insert(taskRead)
        .values({ userId, taskId, readThrough: now })
        .onConflictDoUpdate({
          target: [taskRead.userId, taskRead.taskId],
          set: { readThrough: now },
        })
        .returning({ txid: CURRENT_TXID }),
    ),
});

/** The reader's read mark of the plan marked unread, the instant it was read through left standing; nothing where it stands marked already. */
const markUnread = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: TxidRowSchema,
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .insert(taskRead)
        .values({ userId, taskId, markedUnread: true })
        .onConflictDoUpdate({
          target: [taskRead.userId, taskRead.taskId],
          set: { markedUnread: true },
          setWhere: sql`not ${taskRead.markedUnread}`,
        })
        .returning({ txid: CURRENT_TXID }),
    ),
});

/** The agents the journal names, as their rows name them now; a row that is gone names nothing. */
const findAgentLabels = SqlSchema.findAll({
  Request: Schema.Struct({ agentIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    id: Schema.String,
    kind: Schema.Literals(Object.values(AGENT_KIND)),
    model: Schema.String,
    title: Schema.NullOr(Schema.String),
    automationName: Schema.NullOr(Schema.String),
  }),
  execute: ({ agentIds }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          kind: agentTable.kind,
          model: agentTable.model,
          title: agentTable.title,
          automationName: agentAutomationNameSql(agentTable),
        })
        .from(agentTable)
        .where(inArray(agentTable.id, agentIds)),
    ),
});

/**
 * The agents the journal and the sections' writers name, by id, as their rows
 * name them now, so a renamed agent reads renamed everywhere: the label is
 * the name its tab shows (`agentName`). The row's own
 * account is the one they are read under. Note that an agent is found by
 * its id alone, wherever it works now, because an agent edits any description of
 * its workspace by naming the task (`edit_description`), and the task may move to
 * another workspace after while the agent stays with its own. The ids are
 * the service's own, written by the save, never a caller's.
 */
function agentLabelsOf(
  row: TaskRow,
  sectionWriters: readonly DescriptionSectionWriter[],
): TaskStoreEffect<ReadonlyMap<string, string>> {
  const named = [
    ...row.agentEdits.map((edit) => edit.agentId),
    ...sectionWriters.flatMap((writer) => (writer.agentId === undefined ? [] : [writer.agentId])),
  ];

  const agentIds = [...new Set(named)];

  if (agentIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findAgentLabels({ agentIds }),
    (agents) => new Map(agents.map((agent) => [agent.id, agentName(agent)])),
  );
}

/**
 * Who last changed one section, as its line reads it: a coding agent named by
 * its label, or as an agent whose row is gone, or whose writer was kept
 * before agents were; a member by their id and name, where one is named.
 */
function sectionEditOf(
  writer: DescriptionSectionWriter,
  labels: ReadonlyMap<string, string>,
): DescriptionSectionEdit {
  const { section, actor, at } = writer;
  const label = writer.agentId === undefined ? undefined : labels.get(writer.agentId);

  return {
    section,
    actor,
    ...(actor === DESCRIPTION_ACTOR.AGENT ? { label: label ?? UNKNOWN_AGENT_LABEL } : undefined),
    ...(writer.agentId === undefined ? undefined : { agentId: writer.agentId }),
    ...(writer.by === undefined ? undefined : { by: writer.by }),
    at,
    duringCall: false,
  };
}

/**
 * A coding agent's save from the journal as a description's last edit, for a description
 * whose history has not begun: an agent's save made before it is the newest
 * thing the service can name a writer for.
 */
function journaledEdit(edit: LabeledAgentEdit): DescriptionLastEdit {
  return {
    actor: DESCRIPTION_ACTOR.AGENT,
    label: edit.label,
    agentId: edit.agentId,
    at: edit.at,
    duringCall: false,
  };
}

/**
 * The row's plan, as the window and the model read it for `userId`, the
 * reader, whose own pin it carries: its text as the
 * document's body with no assumptions, since they are a section of the text,
 * who last changed each section, as its revisions read, and the tasks it
 * waits on and that wait on it, each one the reader reaches
 * (`task-block-store.ts`). The row's own account is the one its
 * agents are read under. Its last edit is its newest revision, or, before its
 * history begins, the newest save a coding agent made. A task is saved once
 * a save has moved its last save past its start, which no creation and no
 * carrying over does. The reads but the agents' labels, which wait on the
 * section writers, run together outside a transaction.
 */
function storedTaskOf(userId: string, row: TaskRow): TaskStoreEffect<StoredTask> {
  return Effect.gen(function* () {
    const devices = yield* devicesOf([row]);

    const read = yield* Effect.all(
      {
        pin: findPin({ userId, taskId: row.id }),
        mark: findMark({ userId, taskId: row.id }),
        names: readAccountNames(namedAccountsOf([row], devices)),
        managers: readSeenManagers(userId, [row]),
        written: Effect.flatMap(readSectionWriters(row.id), (sectionWriters) =>
          Effect.map(agentLabelsOf(row, sectionWriters), (labels) => ({ sectionWriters, labels })),
        ),
        lastRevision: readLastEdit(row.id),
        blocks: readTaskBlocks(userId, row.id),
        fileTypes: readDescriptionFileTypes(row.id),
      },
      { concurrency: yield* readConcurrency },
    );

    const { sectionWriters, labels } = read.written;

    const mark = Option.getOrElse(read.mark, () => ({
      readThrough: row.createdAt,
      markedUnread: false,
    }));

    const summary = summaryOf(
      row,
      Option.getOrNull(read.pin),
      mark,
      read.names,
      devices,
      read.managers,
    );

    const agentEdits = row.agentEdits.map((edit) => ({
      ...edit,
      label: labels.get(edit.agentId) ?? UNKNOWN_AGENT_LABEL,
    }));

    const lastEdit = Option.orElse(read.lastRevision, () =>
      Option.map(Option.fromUndefinedOr(agentEdits.at(-1)), journaledEdit),
    );

    return {
      task: {
        ...summary,
        agentEdits: agentEdits.map(({ agentId, label, at }) => ({ agentId, label, at })),
        ...(Option.isSome(lastEdit) ? { lastEdit: lastEdit.value } : undefined),
        description: { body: row.description, assumptions: [] },
        ...(Object.keys(read.fileTypes).length === 0 ? undefined : { fileTypes: read.fileTypes }),
        sectionEdits: sectionWriters.map((writer) => sectionEditOf(writer, labels)),
        ...Option.getOrUndefined(read.blocks),
      },
      ownerId: row.userId,
      githubAccess: row.githubAccess,
      text: row.description,
      agentEdits,
      saved: row.updatedAt.getTime() > row.createdAt.getTime(),
      sectionWriters,
      brief: row.brief ?? undefined,
    };
  });
}

/** The row's plan alone, as the reader reads it, for the reads and writes that answer one. */
function taskOf(userId: string, row: TaskRow): TaskStoreEffect<Task> {
  return Effect.map(storedTaskOf(userId, row), (stored) => stored.task);
}

/** The accounts a line of the list names: each row's owner, its assignee where it has one, and the owner of the device it runs on. */
function namedAccountsOf(
  rows: readonly TaskSummaryRow[],
  devices: ReadonlyMap<string, Device>,
): readonly string[] {
  return rows.flatMap((row) => {
    const deviceOwner = row.deviceId === null ? undefined : devices.get(row.deviceId)?.userId;

    return [row.userId, row.assigneeId, deviceOwner].filter(
      (account): account is string => account !== null && account !== undefined,
    );
  });
}

/** The Managers the rows are under that their reader sees, by id, each as a task names it. */
type SeenManagers = ReadonlyMap<string, TaskManagerRef>;

const findSeenManagers = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, agentIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    id: Schema.String,
    title: Schema.NullOr(Schema.String),
    model: Schema.String,
    face: Schema.NullOr(managerFaceSchema),
  }),
  execute: ({ userId, agentIds }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          title: agentTable.title,
          model: agentTable.model,
          face: agentTable.face,
        })
        .from(agentTable)
        .where(
          and(
            inArray(agentTable.id, [...agentIds]),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            agentReachableBy(userId),
          ),
        ),
    ),
});

/**
 * The Managers the rows are under, as `userId` sees each (`agentReachableBy`):
 * named by its title, or else its model's id, and drawn in its face. A
 * Manager the reader does not see, one on a teammate's own GitHub token
 * among them, is none to them, so no task tells them of it.
 */
function readSeenManagers(
  userId: string,
  rows: readonly TaskSummaryRow[],
): TaskStoreEffect<SeenManagers> {
  const agentIds = [
    ...new Set(rows.flatMap((row) => (row.managerAgentId === null ? [] : [row.managerAgentId]))),
  ];

  if (agentIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findSeenManagers({ userId, agentIds }),
    (found) =>
      new Map(
        found.flatMap(({ id, title, model, face }): [string, TaskManagerRef][] =>
          face === null ? [] : [[id, { agentId: id, name: title ?? model, face }]],
        ),
      ),
  );
}

/** The devices the rows run on, by id; a row in a sandbox names none. */
function devicesOf(rows: readonly TaskSummaryRow[]): TaskStoreEffect<ReadonlyMap<string, Device>> {
  return devicesNamed(
    rows.flatMap((row) =>
      row.machine !== AGENT_MACHINE.DEVICE || row.deviceId === null ? [] : [row.deviceId],
    ),
  );
}

type RunsOn = { readonly runsOn?: TaskRunsOn };

/**
 * Where a line's newest agent runs, as the wire says it for released
 * desktops: nothing for a sandbox or a task with no agent; for a device, its
 * id, its owner named by `names`, and its name, kind, platform, and last
 * beat, each left out once the device's row is gone.
 */
function runsOnOf(
  row: TaskSummaryRow,
  names: ReadonlyMap<string, string>,
  devices: ReadonlyMap<string, Device>,
): RunsOn {
  if (row.machine !== AGENT_MACHINE.DEVICE) return {};
  const found = row.deviceId === null ? undefined : devices.get(row.deviceId);
  const owner = found === undefined ? undefined : names.get(found.userId);

  return {
    runsOn: {
      machine: AGENT_MACHINE.DEVICE,
      ...(found === undefined ? undefined : { deviceId: found.id }),
      ...(found === undefined || owner === undefined
        ? undefined
        : { owner: { userId: found.userId, name: owner } }),
      ...(found === undefined
        ? undefined
        : {
            device: {
              name: found.name,
              // Note that every device runs the host program, so each is named a host; the device row keeps no kind.
              kind: DEVICE_KIND.HOST,
              platform: found.platform,
              seenAt: found.lastSeenAt.getTime(),
            },
          }),
    },
  };
}

/**
 * The row as one line of the list, its owner and its assignee named by `names`. A pin,
 * the reader's own `pinnedAt` and the `pinPosition` they dragged it to, is
 * answered only where it stands; an owner whose account is gone is named by
 * nothing.
 */
function summaryOf(
  row: TaskSummaryRow,
  pin: ReaderPin | null,
  mark: ReaderMark,
  names: ReadonlyMap<string, string>,
  devices: ReadonlyMap<string, Device>,
  managers: SeenManagers,
): TaskSummary {
  const createdAt = row.createdAt.getTime();
  const owner = row.userId === null ? undefined : names.get(row.userId);
  const assignee = row.assigneeId === null ? undefined : names.get(row.assigneeId);

  return {
    id: row.id,
    workspaceId: row.organizationId,
    name: row.name,
    createdAt,
    updatedAt: row.updatedAt.getTime(),
    repository: row.repository,
    ...(row.userId === null ? undefined : { ownerId: row.userId }),
    ...(row.userId === null || owner === undefined
      ? undefined
      : { createdBy: { userId: row.userId, name: owner } }),
    ...originOf(row),
    ...(pin === null ? undefined : { pinnedAt: pin.pinnedAt.getTime() }),
    ...(pin === null || pin.pinPosition === null ? undefined : { pinPosition: pin.pinPosition }),
    readThrough: mark.readThrough.getTime(),
    markedUnread: mark.markedUnread,
    ...(row.completedAt === null ? undefined : { completedAt: row.completedAt.getTime() }),
    status: row.status,
    priority: row.priority,
    number: row.number,
    ...(row.assigneeId === null || assignee === undefined
      ? undefined
      : { assignee: { userId: row.assigneeId, name: assignee } }),
    ...managerOf(row, managers),
    ...runsOnOf(row, names, devices),
    ...(row.parentTaskId === null ? undefined : { parentTaskId: row.parentTaskId }),
    mode: row.mode,
  };
}

type Managed = Pick<TaskSummary, "manager">;

/** The Manager the task is under, as the wire names it to its reader: nothing for a task under none, once its row is gone, and where the reader does not see it (`readSeenManagers`). */
function managerOf(row: TaskSummaryRow, managers: SeenManagers): Managed {
  const seen = row.managerAgentId === null ? undefined : managers.get(row.managerAgentId);

  return seen === undefined ? {} : { manager: seen };
}

type Origin = { readonly origin?: TaskOrigin };

/** Who made a task for its member, as the wire names them: nothing for a task made by hand. */
function originOf(row: TaskSummaryRow): Origin {
  if (row.creatorActor === DESCRIPTION_ACTOR.DEVELOPER) return {};
  const agentId = row.creatorAgentId;

  return {
    origin: { actor: row.creatorActor, ...(agentId === null ? undefined : { agentId }) },
  };
}

const TaskInsertSchema = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  userId: Schema.String,
  organizationId: Schema.String,
  name: Schema.String,
  number: Schema.Number,
  mode: taskModeSchema,
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  assigneeId: Schema.NullOr(Schema.String),
  managerAgentId: Schema.NullOr(Schema.String),
  creatorActor: TaskCreatorActorSchema,
  creatorAgentId: Schema.NullOr(Schema.String),
  repository: Schema.NullOr(Schema.String),
  githubAccess: GitHubAccessSchema,
  parentTaskId: Schema.NullOr(Schema.String),
  description: Schema.String,
  brief: Schema.NullOr(Schema.String),
  now: Schema.Date,
});

/**
 * The status columns of a task that moves to `status` at `now`, the one
 * place they are written: a settled status stamps when the task was finished
 * and who moved it there by hand (`doneBy`, none for a move that names no
 * archiver), and an open one clears both, so a Done or Canceled row always
 * holds its stamp and an open one never does.
 */
function statusColumnsOf(status: TaskStatus, now: Date, doneBy: StoredArchive | undefined) {
  return isTaskSettled(status)
    ? { status, completedAt: now, doneBy: doneBy ?? null }
    : { status, completedAt: null, doneBy: null };
}

/** A task's row as an insert writes it. */
function taskValues(write: typeof TaskInsertSchema.Type) {
  return {
    ...(write.id === undefined ? undefined : { id: write.id }),
    userId: write.userId,
    organizationId: write.organizationId,
    name: write.name,
    number: write.number,
    mode: write.mode,
    ...statusColumnsOf(write.status, write.now, undefined),
    priority: write.priority,
    assigneeId: write.assigneeId,
    managerAgentId: write.managerAgentId,
    creatorActor: write.creatorActor,
    creatorAgentId: write.creatorAgentId,
    repository: write.repository,
    githubAccess: write.githubAccess,
    parentTaskId: write.parentTaskId,
    description: write.description,
    brief: write.brief,
    createdAt: write.now,
    updatedAt: write.now,
  };
}

const insertTask = SqlSchema.findOne({
  Request: TaskInsertSchema,
  Result: Schema.Struct({ ...TaskRowSchema.fields, txid: Schema.String }),
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(task)
        .values(taskValues(write))
        .returning({ ...TASK_COLUMNS, txid: CURRENT_TXID }),
    ),
});

/** A task inserted under its id where none stands under it yet, and the transaction it was written in; nothing where one does, written by nothing. */
const insertTaskOnce = SqlSchema.findOneOption({
  Request: TaskInsertSchema,
  Result: Schema.Struct({ ...TaskRowSchema.fields, txid: Schema.String }),
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(task)
        .values(taskValues(write))
        .onConflictDoNothing({ target: task.id })
        .returning({ ...TASK_COLUMNS, txid: CURRENT_TXID }),
    ),
});

/**
 * The workspace's next task number, taken from its counter in one statement:
 * one for its first task, and one past the last it handed out after, so a
 * number is never handed out twice, though one taken by a write that then
 * failed is skipped.
 */
const takeTaskNumber = SqlSchema.findOne({
  Request: Schema.String,
  Result: Schema.Struct({ lastNumber: Schema.Number }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .insert(taskNumberCounter)
        .values({ organizationId, lastNumber: 1 })
        .onConflictDoUpdate({
          target: taskNumberCounter.organizationId,
          set: { lastNumber: sql`${taskNumberCounter.lastNumber} + 1` },
        })
        .returning({ lastNumber: taskNumberCounter.lastNumber }),
    ),
});

/** The number the workspace's next task takes. */
function nextTaskNumber(organizationId: string): TaskStoreEffect<number> {
  return takeTaskNumber(organizationId).pipe(
    Effect.map((taken) => taken.lastNumber),
    // An upsert that returned no row is the database breaking its own contract, not an outcome.
    Effect.catchTag("NoSuchElementError", Effect.die),
  );
}

const findTasks = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String }),
  Result: TaskListRowSchema,
  execute: ({ userId }) =>
    Database.use((db) =>
      db
        .select({
          ...TASK_SUMMARY_COLUMNS,
          pinnedAt: taskPin.pinnedAt,
          pinPosition: taskPin.position,
          ...READER_MARK_COLUMNS,
          blocked: taskBlockedFor(userId),
          blockedBy: taskBlockIdsFor(userId, TASK_BLOCK_RELATION.BLOCKED_BY),
          blocks: taskBlockIdsFor(userId, TASK_BLOCK_RELATION.BLOCKS),
          madeByRun: taskMadeByRun(task.id),
        })
        .from(task)
        .leftJoin(taskPin, readersPin(userId))
        .leftJoin(taskRead, readersMark(userId))
        .where(taskReachableBy(userId))
        .orderBy(desc(task.createdAt), desc(task.id)),
    ),
});

const findTask = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: TaskRowSchema,
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db.select(TASK_COLUMNS).from(task).where(reachableTask(userId, taskId)).limit(1),
    ),
});

const findTaskWorkspace = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ organizationId: task.organizationId })
        .from(task)
        .where(reachableTask(userId, taskId))
        .limit(1),
    ),
});

/** The columns of a task `readTaskHeaders` answers: every one but its description's. */
const findTaskHeaders = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, taskIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    id: Schema.String,
    organizationId: Schema.String,
    userId: Schema.NullOr(Schema.String),
    name: Schema.String,
    repository: Schema.NullOr(Schema.String),
    status: taskStatusSchema,
    parentTaskId: Schema.NullOr(Schema.String),
    mode: taskModeSchema,
    assigneeId: Schema.NullOr(Schema.String),
    managerAgentId: Schema.NullOr(Schema.String),
    number: Schema.Number,
    githubAccess: GitHubAccessSchema,
  }),
  execute: ({ userId, taskIds }) =>
    Database.use((db) =>
      db
        .select({
          id: task.id,
          organizationId: task.organizationId,
          userId: task.userId,
          name: task.name,
          repository: task.repository,
          status: task.status,
          parentTaskId: task.parentTaskId,
          mode: task.mode,
          assigneeId: task.assigneeId,
          managerAgentId: task.managerAgentId,
          number: task.number,
          githubAccess: task.githubAccess,
        })
        .from(task)
        .where(and(inArray(task.id, [...taskIds]), taskReachableBy(userId))),
    ),
});

const replaceText = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.String,
    text: Schema.String,
    agentEdits: Schema.optionalKey(Schema.Array(descriptionAgentEditSchema)),
    now: Schema.Date,
  }),
  Result: TaskRowSchema,
  execute: ({ userId, taskId, text, agentEdits, now }) =>
    Database.use((db) =>
      db
        .update(task)
        .set({
          description: text,
          ...(agentEdits ? { agentEdits } : undefined),
          updatedAt: now,
        })
        .where(reachableTask(userId, taskId))
        .returning(TASK_COLUMNS),
    ),
});

/** The task row under its own lock, so a change and a save of the same task run one after the other. */
const lockTask = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: TaskRowSchema,
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db.select(TASK_COLUMNS).from(task).where(reachableTask(userId, taskId)).for("update"),
    ),
});

const hasChildren = SqlSchema.findOneOption({
  Request: Schema.Struct({ taskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ taskId }) =>
    Database.use((db) =>
      db.select({ id: task.id }).from(task).where(eq(task.parentTaskId, taskId)).limit(1),
    ),
});

/**
 * Refuses a change that names another repository for a task in a tree: one
 * with a parent, or with children, works in its tree's repository, so only
 * the repository it already holds, spelled as GitHub spells it, may be named.
 */
const treeRepositoryHeld = Effect.fnUntraced(function* (
  locked: Pick<TaskRow, "id" | "repository" | "parentTaskId">,
  asked: string | null,
): Effect.fn.Return<void, TaskStoreFailure | TaskTreeRepositoryLocked, DatabaseServices> {
  if (sameRepository(asked, locked.repository)) return;

  const inTree =
    locked.parentTaskId !== null || Option.isSome(yield* hasChildren({ taskId: locked.id }));

  if (inTree) return yield* new TaskTreeRepositoryLocked();
});

/**
 * The child and the parent a parent write names, each where the account
 * reaches it, under an update lock taken in id order, so two writes joining
 * the same two tasks never wait on each other crosswise, and neither task
 * moves to another workspace while the write stands on what it read.
 */
const lockTaskPair = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, taskIds: Schema.Array(Schema.String) }),
  Result: TaskRowSchema,
  execute: ({ userId, taskIds }) =>
    Database.use((db) =>
      db
        .select(TASK_COLUMNS)
        .from(task)
        .where(and(inArray(task.id, taskIds), taskReachableBy(userId)))
        .orderBy(task.id)
        .for("update"),
    ),
});

/**
 * The task, where it stands among the proposed parent's ancestors, the
 * parent itself first. Note that the walk follows every row, a task the
 * account does not reach among them, because a loop through a hidden task
 * is a loop still; `union` drops a task already walked, so a walk ends.
 */
const findAmongAncestors = SqlSchema.findOneOption({
  Request: Schema.Struct({ taskId: Schema.String, parentTaskId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ taskId, parentTaskId }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        with recursive upward(id, parent_task_id) as (
          select id, parent_task_id from task where id = ${parentTaskId}
          union
          select task.id, task.parent_task_id from task
            join upward on task.id = upward.parent_task_id
        )
        select id::text as id from upward where id = ${taskId} limit 1`,
    ),
});

/** The task row as it stands, unlocked: what a caller reads to refuse a change before it stops anything. */
const readTaskRow = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: TaskRowSchema,
  execute: ({ userId, taskId }) =>
    Database.use((db) => db.select(TASK_COLUMNS).from(task).where(reachableTask(userId, taskId))),
});

/**
 * Refuses, with `TaskTreeRepositoryLocked`, a repository another than the
 * one a task in a tree holds, as `updateTaskCommitted` does under the task's
 * lock; a caller that stops work before it writes asks first, so a refused
 * change stops nothing. A task the account does not reach passes, for the
 * write to answer as not found.
 */
export function checkTreeRepository(
  userId: string,
  taskId: string,
  asked: string | null,
): Effect.Effect<void, TaskStoreFailure | TaskTreeRepositoryLocked, DatabaseServices> {
  return Effect.flatMap(readTaskRow({ userId, taskId }), (row) =>
    Option.isNone(row) ? Effect.void : treeRepositoryHeld(row.value, asked),
  );
}

/** The columns of the row a change writes: the pin is the reader's own and none of the row's. */
const TaskColumnChangesSchema = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  organizationId: Schema.optionalKey(Schema.String),
  repository: Schema.optionalKey(Schema.NullOr(Schema.String)),
  githubAccess: Schema.optionalKey(GitHubAccessSchema),
  number: Schema.optionalKey(Schema.Number),
  status: Schema.optionalKey(taskStatusSchema),
  completedAt: Schema.optionalKey(Schema.NullOr(Schema.Date)),
  doneBy: Schema.optionalKey(ArchivedByColumnSchema),
  priority: Schema.optionalKey(taskPrioritySchema),
  assigneeId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  managerAgentId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  parentTaskId: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

type TaskColumnChanges = typeof TaskColumnChangesSchema.Type;

/** The row changed: whichever of the name, the workspace and its number there, the repository, the status, the priority, the assignee, and the Manager the change names, in one statement. */
const applyChanges = SqlSchema.findOne({
  Request: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.String,
    ...TaskColumnChangesSchema.fields,
  }),
  Result: Schema.Struct({ ...TaskRowSchema.fields, txid: Schema.String }),
  execute: ({ userId, taskId, ...changes }) =>
    Database.use((db) =>
      db
        .update(task)
        .set(changes)
        .where(reachableTask(userId, taskId))
        .returning({ ...TASK_COLUMNS, txid: CURRENT_TXID }),
    ),
});

const removeTask = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .delete(task)
        .where(reachableTask(userId, taskId))
        .returning({ id: task.id, txid: CURRENT_TXID }),
    ),
});

/** The conversations of the task's coding agents, read before the delete cascades the rows that name them. */
const findAgentConversations = SqlSchema.findAll({
  Request: TaskKeySchema,
  Result: Schema.Struct({ id: Schema.String, conversationId: Schema.String }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id, conversationId: agentTable.conversationId })
        .from(agentTable)
        .innerJoin(task, eq(task.id, agentTable.taskId))
        .where(reachableTask(userId, taskId)),
    ),
});

/**
 * The name written only where the task still stands untitled, so the check
 * and the write are one statement and a name a member gave the task
 * meanwhile is never written over.
 */
const nameUntitled = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, taskId: Schema.String, name: Schema.String }),
  Result: TaskIdRowSchema,
  execute: ({ userId, taskId, name }) =>
    Database.use((db) =>
      db
        .update(task)
        .set({ name })
        .where(and(reachableTask(userId, taskId), eq(task.name, UNTITLED_TASK_NAME)))
        .returning({ id: task.id }),
    ),
});

/** A started task's row as it is inserted: its name, or Untitled, its description's text, empty where none is named, and its brief, or none for a blank one. */
const insertOf = (userId: string, started: NewTask & { readonly id?: string }) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const named = started.name?.trim() ?? "";
    const brief = started.brief?.trim() ?? "";

    return {
      ...(started.id === undefined ? undefined : { id: started.id }),
      userId,
      organizationId: started.organizationId,
      name: named.length > 0 ? named : UNTITLED_TASK_NAME,
      repository: started.repository ?? null,
      githubAccess: started.githubAccess ?? GITHUB_ACCESS.APP,
      parentTaskId: started.parentTaskId ?? null,
      description: started.text ?? "",
      brief: brief.length > 0 ? brief : null,
      mode: TASK_MODE.AGENT,
      status: started.status ?? TASK_STATUS.TODO,
      priority: started.priority ?? TASK_PRIORITY.NONE,
      assigneeId: started.assigneeId ?? null,
      managerAgentId: started.managerAgentId ?? null,
      creatorActor: started.origin?.actor ?? DESCRIPTION_ACTOR.DEVELOPER,
      creatorAgentId: started.origin?.agentId ?? null,
      number: yield* nextTaskNumber(started.organizationId),
      now,
    };
  });

/** Refuses an assignee who is no member of the workspace with `TaskAssigneeNotMember`; no one assigned passes. */
function assigneeAdmitted(
  assigneeId: string | null | undefined,
  organizationId: string,
): Effect.Effect<void, TaskStoreFailure | TaskAssigneeNotMember, DatabaseServices> {
  if (assigneeId === undefined || assigneeId === null) return Effect.void;

  return Effect.flatMap(isWorkspaceMember(assigneeId, organizationId), (member) =>
    member ? Effect.void : Effect.fail(new TaskAssigneeNotMember()),
  );
}

const findAdmittedManager = SqlSchema.findOneOption({
  Request: Schema.Struct({ agentId: Schema.String, organizationId: Schema.String }),
  Result: TaskIdRowSchema,
  execute: ({ agentId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            isNull(agentTable.taskId),
            eq(agentTable.organizationId, organizationId),
            isNull(agentTable.archivedAt),
          ),
        ),
    ),
});

/**
 * Refuses a Manager the write may not put a task under with
 * `TaskManagerRefused`: any agent but an unarchived Manager on no task of
 * the workspace. No Manager passes.
 */
export function managerAdmitted(
  managerAgentId: string | null | undefined,
  organizationId: string,
): Effect.Effect<void, TaskStoreFailure | TaskManagerRefused, DatabaseServices> {
  if (managerAgentId === undefined || managerAgentId === null) return Effect.void;

  return Effect.flatMap(
    findAdmittedManager({ agentId: managerAgentId, organizationId }),
    (found) => (Option.isSome(found) ? Effect.void : Effect.fail(new TaskManagerRefused())),
  );
}

/**
 * The start as its row is written: its assignee and its Manager admitted,
 * or refused as `assigneeAdmitted` and `managerAdmitted` refuse them, and
 * the Manager it inherits taken where it names none and the store still
 * admits it, else left out.
 */
function startAdmitted<T extends NewTask>(
  started: T,
): Effect.Effect<
  T,
  TaskStoreFailure | TaskAssigneeNotMember | TaskManagerRefused,
  DatabaseServices
> {
  return Effect.gen(function* () {
    const { organizationId, managerAgentId, inheritedManagerAgentId } = started;
    yield* assigneeAdmitted(started.assigneeId, organizationId);
    yield* managerAdmitted(managerAgentId, organizationId);

    if (managerAgentId !== undefined || inheritedManagerAgentId === undefined) return started;

    const inherited = yield* findAdmittedManager({
      agentId: inheritedManagerAgentId,
      organizationId,
    });

    return Option.isSome(inherited)
      ? { ...started, managerAgentId: inheritedManagerAgentId }
      : started;
  });
}

/** A task as a write left it, and the transaction it committed in; none where it changed no row. */
export interface TaskCommitted<A> {
  readonly task: A;
  readonly txid?: string;
}

/**
 * A task changed, as `updateTaskCommitted` answers it: with the agents its
 * move to Done archived with it, none for any other change, and whether this
 * write moved its status, read under the row's lock, so two changes naming
 * one status that race are told apart.
 */
export interface TaskChanged extends TaskCommitted<Task> {
  readonly archived: readonly TaskArchivedAgent[];
  readonly statusMoved: boolean;
}

/**
 * Starts a task as `insertOf` writes it; an assignee who is no member of
 * its workspace refuses it with `TaskAssigneeNotMember`, and a Manager the
 * write does not admit with `TaskManagerRefused`, nothing written.
 */
export function createTask(
  userId: string,
  started: NewTask,
): Effect.Effect<
  Task,
  TaskStoreFailure | TaskAssigneeNotMember | TaskManagerRefused,
  DatabaseServices
> {
  return Effect.map(createTaskCommitted(userId, started), (created) => created.task.task);
}

/**
 * The row a start writes, as `insertOf` makes it, once its assignee and
 * its Manager are admitted (`startAdmitted`) and the other tasks `holding` names are held for update in id
 * order. Note that they are held once the task's number is taken and before
 * its row is written, because every start takes the workspace's number
 * before its row's reference to a parent locks that parent, and a relation
 * change locks its two tasks in id order, so a start holding them any other
 * way would hold a lock one of those waits on while it waits on theirs.
 */
function startedValues(
  userId: string,
  started: NewTask & { readonly id?: string },
  holding: readonly string[],
) {
  return Effect.gen(function* () {
    const values = yield* insertOf(userId, yield* startAdmitted(started));

    if (holding.length > 0) yield* lockTasksForBlocks(userId, holding);

    return values;
  });
}

/**
 * A task started, as `createTask` starts one, as the service holds it, so a
 * Start on it in the same request need not read it again, and the
 * transaction its row was written in. `holding` names the other tasks the
 * caller's transaction goes on to change, held as `startedValues` holds
 * them.
 */
export function createTaskCommitted(
  userId: string,
  started: NewTask,
  holding: readonly string[] = [],
): Effect.Effect<
  TaskCommitted<StoredTask>,
  TaskStoreFailure | TaskAssigneeNotMember | TaskManagerRefused,
  DatabaseServices
> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const values = yield* startedValues(userId, started, holding);

        const { txid, ...row } = yield* insertTask(values).pipe(
          // An insert that returned no row is the database breaking its own contract, not an outcome.
          Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
        );

        yield* followStartedTask({ taskId: row.id, starterId: userId, assigneeId: row.assigneeId });

        return { task: yield* storedTaskOf(userId, row), txid };
      }),
    ),
  );
}

/** A task as a start answers it: whether this start made it, and the transaction it was written in where it did. */
export interface TaskStartCommitted extends TaskCommitted<StoredTask> {
  readonly made: boolean;
}

/**
 * A task started as `createTaskCommitted` starts one, under the id its
 * maker chose, as a client that draws the task before the service answers
 * mints one. Where a task stands under that id already, nothing is
 * written: one the account reaches, as the same start sent again finds the
 * one it made, is answered as its read shows it, with no transaction, since
 * no write of this start's made it; any other, another account's or one
 * the account reaches no more, refuses the start with `TaskIdTaken`, which
 * carries nothing of it. The task is read before its number is taken, so a
 * start sent again skips none.
 */
export function createTaskCommittedOnce(
  userId: string,
  started: NewTask & { readonly id: string },
  holding: readonly string[] = [],
): Effect.Effect<
  TaskStartCommitted,
  TaskStoreFailure | TaskAssigneeNotMember | TaskManagerRefused | TaskIdTaken,
  DatabaseServices
> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const before = yield* readTask(userId, started.id);

        if (Option.isSome(before)) return { task: before.value, made: false };
        const values = yield* startedValues(userId, started, holding);
        const inserted = yield* insertTaskOnce(values);

        if (Option.isSome(inserted)) {
          const { txid, ...row } = inserted.value;
          yield* followStartedTask({
            taskId: row.id,
            starterId: userId,
            assigneeId: row.assigneeId,
          });

          return { task: yield* storedTaskOf(userId, row), txid, made: true };
        }

        // Note that a start under the same id that committed meanwhile reads as made, because the insert
        // waited on it, and a task the account does not reach reads as none, which the start is refused as.
        const raced = yield* readTask(userId, started.id);

        if (Option.isNone(raced)) return yield* new TaskIdTaken();

        return { task: raced.value, made: false };
      }),
    ),
  );
}

/**
 * Starts a task under the id its maker chose, as an agent's call makes one
 * under an id drawn from its own key, its description's text the one given, where
 * no task stands under that id yet; nothing where one does, so the call run
 * again, even at once, makes one task between them.
 */
export function createTaskOnce(
  userId: string,
  started: NewTask & { readonly id: string; readonly text: string },
): Effect.Effect<
  Option.Option<Task>,
  TaskStoreFailure | TaskAssigneeNotMember | TaskManagerRefused,
  DatabaseServices
> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const values = yield* insertOf(userId, yield* startAdmitted(started));
        const row = yield* insertTaskOnce(values);

        if (Option.isSome(row)) {
          const { id: taskId, assigneeId } = row.value;
          yield* followStartedTask({ taskId, starterId: userId, assigneeId });
        }

        return yield* Effect.transposeOption(Option.map(row, (made) => taskOf(userId, made)));
      }),
    ),
  );
}

/**
 * Every task of every workspace the account is a member of, newest started first, without their documents.
 * Nothing but starting a task moves the order: opening, reading, saving,
 * pinning, and settling one leave every row where it stood, and the order a
 * pin draws is the window's to draw from `pinPosition` and `pinnedAt`. A
 * task waiting on an open task the account reaches is marked blocked
 * (`taskBlockedFor`) and names the tasks it waits on and that wait on it
 * (`taskBlockIdsFor`), and one an automation's run made for itself is marked
 * so (`taskMadeByRun`).
 */
export function listTasks(userId: string): TaskStoreEffect<readonly TaskSummary[]> {
  return Effect.gen(function* () {
    const rows = yield* findTasks({ userId });
    const devices = yield* devicesOf(rows);
    const names = yield* readAccountNames(namedAccountsOf(rows, devices));
    const managers = yield* readSeenManagers(userId, rows);

    return rows.map((row) => ({
      ...summaryOf(
        row,
        row.pinnedAt === null ? null : { pinnedAt: row.pinnedAt, pinPosition: row.pinPosition },
        row,
        names,
        devices,
        managers,
      ),
      ...(row.blocked ? { blocked: true } : undefined),
      blockedBy: row.blockedBy,
      blocks: row.blocks,
      ...(row.madeByRun ? { madeByRun: true } : undefined),
    }));
  });
}

/**
 * The task with its saved document and its conversation, or nothing for a
 * task of a workspace the account is not in. This is the read the window opens a task
 * through and the brain starts and resumes from.
 */
export function readTask(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<StoredTask>> {
  return Effect.flatMap(findTask({ userId, taskId }), (found) =>
    Effect.transposeOption(Option.map(found, (row) => storedTaskOf(userId, row))),
  );
}

/**
 * The task as `readTask` answers it to the window, without the rest the
 * service holds beside it: what opening a description and answering one after a
 * write need. Nothing for a task of a
 * workspace the account is not in.
 */
export function readTaskDescription(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<Task>> {
  return Effect.flatMap(findTask({ userId, taskId }), (found) =>
    Effect.transposeOption(Option.map(found, (row) => taskOf(userId, row))),
  );
}

/**
 * The workspace of a task the account reaches, as `readTask` would name it,
 * in one statement rather than the whole task: what a GitHub read of the
 * task's repository needs, once per agent where a delivery reads several.
 */
export function readTaskWorkspace(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(
    findTaskWorkspace({ userId, taskId }),
    Option.map((row) => row.organizationId),
  );
}

/** A task as `readTaskHeader` reads it: where it stands and whose it is, without its description. */
export interface TaskHeader {
  readonly workspaceId: string;
  /** The account that started it; null once that account is deleted. */
  readonly ownerId: string | null;
  readonly name: string;
  readonly repository: string | null;
  readonly status: TaskStatus;
  /** The task it is a child of; null for a task at the top. */
  readonly parentTaskId: string | null;
  readonly mode: TaskMode;
  /** The member it is assigned to; null for none. */
  readonly assigneeId: string | null;
  /** The Manager it is under; null for none. */
  readonly managerAgentId: string | null;
  /** Its number in its workspace, which its links name it by (`taskLinkStep`). */
  readonly number: number;
  /** How its repository was reached as it was named: the workspace's GitHub App, or its owner's own token. */
  readonly githubAccess: GitHubAccess;
}

/**
 * A task the account reaches, as `readTask` would answer it, in one
 * statement and without its description or its history: what a read
 * that only refuses a task, finds its workspace or its repository, or names
 * it needs. Nothing where the account reaches none.
 */
export function readTaskHeader(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<TaskHeader>> {
  return Effect.map(readTaskHeaders(userId, [taskId]), (headers) =>
    Option.fromUndefinedOr(headers.get(taskId)),
  );
}

/** The tasks among those named the account reaches, as `readTaskHeader` answers each, in one statement, keyed by id; one it reaches none of is absent. */
export function readTaskHeaders(
  userId: string,
  taskIds: readonly string[],
): TaskStoreEffect<ReadonlyMap<string, TaskHeader>> {
  if (taskIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findTaskHeaders({ userId, taskIds }),
    (rows) =>
      new Map(
        rows.map((row): [string, TaskHeader] => [
          row.id,
          {
            workspaceId: row.organizationId,
            ownerId: row.userId,
            name: row.name,
            repository: row.repository,
            status: row.status,
            parentTaskId: row.parentTaskId,
            mode: row.mode,
            assigneeId: row.assigneeId,
            managerAgentId: row.managerAgentId,
            number: row.number,
            githubAccess: row.githubAccess,
          },
        ]),
      ),
  );
}

/**
 * The task as `readTask` reads it, held under the row's lock until the
 * enclosing transaction ends, so a save formatted from it is not crossed by
 * a rename.
 */
export function readTaskForUpdate(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<StoredTask>> {
  return Effect.flatMap(lockTask({ userId, taskId }), (locked) =>
    Effect.transposeOption(Option.map(locked, (row) => storedTaskOf(userId, row))),
  );
}

/** What a save of a description's text writes beside it, where it is handed. */
export interface DescriptionTextSaveExtras {
  /** The coding agents' journal. */
  readonly agentEdits?: readonly DescriptionAgentEdit[];
}

/**
 * Replaces the text of a task that is one document, with the agents' journal
 * where it is handed, and answers the task as saved, or nothing where the account reaches no such task; nothing
 * is ever created here.
 */
export function saveDescriptionText(
  userId: string,
  taskId: string,
  text: string,
  extras: DescriptionTextSaveExtras = {},
): TaskStoreEffect<Option.Option<Task>> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const row = yield* replaceText({ userId, taskId, text, ...extras, now });

    return yield* Effect.transposeOption(Option.map(row, (saved) => taskOf(userId, saved)));
  });
}

/**
 * The columns of the row the change names; none where it names only a pin.
 * A move takes `movedNumber`, the
 * next number of the workspace it moves to. A status that moves writes its
 * columns as every move does (`statusColumnsOf`), `doneBy` naming who moved
 * it to Done or Canceled; one asked for as it already stands leaves them
 * where they were.
 */
function columnChangesOf(
  changes: TaskChanges,
  standing: TaskRow,
  now: Date,
  movedNumber: number | undefined,
  doneBy: StoredArchive | undefined,
): TaskColumnChanges {
  return {
    ...(changes.name === undefined ? undefined : { name: changes.name }),
    ...(movedNumber === undefined || changes.organizationId === undefined
      ? undefined
      : { organizationId: changes.organizationId, number: movedNumber }),
    ...(changes.repository === undefined
      ? undefined
      : {
          repository: changes.repository,
          githubAccess: changes.githubAccess ?? GITHUB_ACCESS.APP,
        }),
    ...(changes.status === undefined || changes.status === standing.status
      ? undefined
      : statusColumnsOf(changes.status, now, doneBy)),
    ...(changes.priority === undefined ? undefined : { priority: changes.priority }),
    ...(changes.assigneeId === undefined ? undefined : { assigneeId: changes.assigneeId }),
    ...(changes.managerAgentId === undefined
      ? undefined
      : { managerAgentId: changes.managerAgentId }),
  };
}

/** The reader's own read mark of the plan set as asked (`READ_MARK`); every other member's stands as it was. */
function markAsAsked(
  userId: string,
  taskId: string,
  mark: ReadMark,
  now: Date,
): TaskStoreEffect<Option.Option<typeof TxidRowSchema.Type>> {
  switch (mark) {
    case READ_MARK.READ:
      return markRead({ userId, taskId, now });
    case READ_MARK.SEEN:
      return markSeen({ userId, taskId, now });
    case READ_MARK.UNREAD:
      return markUnread({ userId, taskId });
  }
}

/**
 * The reader's own pin of the plan set as asked: from now, or from the
 * instant already standing, at the position given where one is; or taken
 * away. Every other member's pin stands as it was.
 */
function pinAsAsked(
  userId: string,
  taskId: string,
  pinned: boolean,
  position: string | undefined,
  now: Date,
): TaskStoreEffect<Option.Option<typeof TxidRowSchema.Type>> {
  if (!pinned) return removePin({ userId, taskId });

  return position === undefined
    ? insertPin({ userId, taskId, now })
    : placePin({ userId, taskId, position, now });
}

/**
 * Every member's entries for the plan taken out of their sections, as it
 * moves to another workspace: a section is one workspace's, so a plan that
 * leaves it leaves every section there, and one moved back later stands
 * under Tasks rather than where it once was kept.
 */
const leaveSections = SqlSchema.void({
  Request: Schema.String,
  execute: (taskId) =>
    Database.use((db) => db.delete(taskSectionEntry).where(eq(taskSectionEntry.taskId, taskId))),
});

/**
 * The task's agents and inbox moved along with it to another workspace, so
 * no row of the task's stays tied to the workspace it left, whose deletion
 * would otherwise take them with it.
 */
const followingAgentsAndInbox = Effect.fnUntraced(function* (
  taskId: string,
  organizationId: string,
) {
  yield* Database.use((db) =>
    db.update(agentTable).set({ organizationId }).where(eq(agentTable.taskId, taskId)),
  );
  yield* Database.use((db) =>
    db.update(inboxItem).set({ organizationId }).where(eq(inboxItem.taskId, taskId)),
  );
  yield* Database.use((db) =>
    db.update(attachment).set({ organizationId }).where(eq(attachment.taskId, taskId)),
  );
});

const TaskStandingAgentSchema = Schema.Struct({
  id: Schema.String,
  conversationId: Schema.String,
  createdAt: InstantColumnSchema,
  /** Whether it was started blank, handed neither the description nor a prompt. */
  blank: Schema.Boolean,
});

const TaskArchivedAgentSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
});

/**
 * The task's agents still standing unarchived, or the one named among them,
 * or every agent of it, archived ones too, where `withArchived` asks, each
 * with its conversation locked, the lock every write of its lines and
 * turns takes, in the conversations' order, so two turns ending on one task
 * never wait on each other. A line handed to an agent stands awaiting from before
 * its runtime hears it (`dispatch-claim.ts`), so the caller's guard reads
 * such an agent at work.
 */
const lockStandingAgents = SqlSchema.findAll({
  Request: Schema.Struct({
    taskId: Schema.String,
    agentId: Schema.optionalKey(Schema.String),
    withArchived: Schema.optionalKey(Schema.Boolean),
  }),
  Result: TaskStandingAgentSchema,
  execute: ({ taskId, agentId, withArchived }) =>
    Database.use((db) =>
      db
        .select({
          id: agentTable.id,
          conversationId: agentTable.conversationId,
          createdAt: agentTable.createdAt,
          blank: sql<boolean>`${agentTable.descriptionSnapshot} is null and ${agentTable.prompt} is null`,
        })
        .from(agentTable)
        .innerJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(
          and(
            eq(agentTable.taskId, taskId),
            agentId === undefined ? undefined : eq(agentTable.id, agentId),
            withArchived === true ? undefined : isNull(agentTable.archivedAt),
          ),
        )
        .orderBy(conversations.id)
        .for("update", { of: conversations }),
    ),
});

/** The agents named archived with their task at its stamp, as the archiver given, where they still stand unarchived; who they are. */
const stampArchivedWithTask = SqlSchema.findAll({
  Request: Schema.Struct({
    agentIds: Schema.Array(Schema.String),
    archivedAt: Schema.Date,
    archivedBy: ArchivedByColumnSchema,
  }),
  Result: TaskArchivedAgentSchema,
  execute: ({ agentIds, archivedAt, archivedBy }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ archivedAt, archivedBy })
        .where(and(inArray(agentTable.id, [...agentIds]), isNull(agentTable.archivedAt)))
        .returning({
          id: agentTable.id,
          userId: agentTable.userId,
          conversationId: agentTable.conversationId,
        }),
    ),
});

/** The task's agents archived with it since its Done stamped `since`, each with its archive's stamp, locked until the caller commits. */
const lockArchivedWithTask = SqlSchema.findAll({
  Request: Schema.Struct({ taskId: Schema.String, since: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String, archivedAt: InstantColumnSchema }),
  execute: ({ taskId, since }) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id, archivedAt: agentTable.archivedAt })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.taskId, taskId),
            gte(agentTable.archivedAt, since),
            sql`(${agentTable.archivedBy} ->> 'withTask') = 'true'`,
          ),
        )
        .orderBy(agentTable.id)
        .for("update"),
    ),
});

/** The agents named brought back from their archives, who archived them cleared with it. */
const clearArchives = SqlSchema.void({
  Request: Schema.Array(Schema.String),
  execute: (agentIds) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ archivedAt: null, archivedBy: null })
        .where(inArray(agentTable.id, [...agentIds])),
    ),
});

/**
 * The task's standing agents, or the one named among them, that the guard
 * reads idle under their conversations' locks, archived with the task at
 * `now` by the archiver given, marked `withTask` so the task's move off
 * Done or Canceled brings them back; who they are. In the task's own move, the
 * agent that is the archiver itself stands, since it is still answering
 * whoever asked; the one named as its turn ends is archived even where it
 * moved the task itself, its answer given. The caller
 * settles their open asks once the task's own are settled, so those read as
 * the task's.
 */
const archivedIdleWithTask = Effect.fnUntraced(function* <R>(
  taskId: string,
  agentId: string | undefined,
  archive: TaskDoneArchive<R>,
  now: Date,
) {
  const agents = yield* lockStandingAgents(
    agentId === undefined ? { taskId } : { taskId, agentId },
  );

  if (agents.length === 0) return [];
  const idle = yield* archive.idle(agents);

  const agentIds = agents
    .filter(
      ({ id }) => idle.has(id) && (agentId !== undefined || id !== archive.archivedBy.agentId),
    )
    .map(({ id }) => id);

  if (agentIds.length === 0) return [];

  return yield* stampArchivedWithTask({
    agentIds,
    archivedAt: now,
    archivedBy: { ...archive.archivedBy, withTask: true },
  });
});

/**
 * The agents the task's Done or Canceled stamped at `completedAt` archived with it, and
 * those archived with it as their turns ended since, brought back, the
 * items its archive settled left settled (`inbox-settle.ts`); one archived
 * on its own stays archived.
 */
const broughtBackWithTask = Effect.fnUntraced(function* (taskId: string, completedAt: Date) {
  const archived = yield* lockArchivedWithTask({ taskId, since: completedAt });

  if (archived.length === 0) return;
  yield* clearArchives(archived.map(({ id }) => id));
});

/** Who moves a task's status: a member or a coding agent by hand (`updateTask`), or work taking the task up (`beginTaskWork`). */
const TASK_MOVER = { HAND: "hand", WORK: "work" } as const;

type TaskMover = (typeof TASK_MOVER)[keyof typeof TASK_MOVER];

/** Which side of settled a status stands on (`TASK_SETTLED`). */
const TASK_STANDING = { OPEN: "open", SETTLED: "settled" } as const;

type TaskStanding = (typeof TASK_STANDING)[keyof typeof TASK_STANDING];

/**
 * What a status move does beyond its row. Bringing back undoes the standing
 * Done or Canceled's archive by its stamp, and runs only where the row
 * holds one; archiving runs only where the mover hands an archiver. No move
 * opens again an item a settle closed (`inbox-settle.ts`).
 */
const TASK_MOVE_EFFECT = {
  /** The agents the standing Done or Canceled archived with the task brought back (`broughtBackWithTask`). */
  BRING_BACK_AGENTS: "bring-back-agents",
  /** The task's idle agents archived with it as the mover's archiver (`archivedIdleWithTask`). */
  ARCHIVE_IDLE_AGENTS: "archive-idle-agents",
  /** The task's open asks settled (`settleTaskInboxItems`). */
  SETTLE_INBOX: "settle-inbox",
} as const;

type TaskMoveEffect = (typeof TASK_MOVE_EFFECT)[keyof typeof TASK_MOVE_EFFECT];

/**
 * Every status move's effects, by its mover and the sides it moves from and
 * to; a move within a side by hand, such as Done to Canceled, brings back
 * the standing archive's agents and makes its own settle. Work opens nothing and brings no agent
 * back, and only ever moves a task to In progress, so its moves to settled
 * do nothing.
 */
const TASK_MOVE_EFFECTS = {
  [TASK_MOVER.HAND]: {
    [TASK_STANDING.OPEN]: {
      [TASK_STANDING.OPEN]: [],
      [TASK_STANDING.SETTLED]: [
        TASK_MOVE_EFFECT.ARCHIVE_IDLE_AGENTS,
        TASK_MOVE_EFFECT.SETTLE_INBOX,
      ],
    },
    [TASK_STANDING.SETTLED]: {
      [TASK_STANDING.OPEN]: [TASK_MOVE_EFFECT.BRING_BACK_AGENTS],
      [TASK_STANDING.SETTLED]: [
        TASK_MOVE_EFFECT.BRING_BACK_AGENTS,
        TASK_MOVE_EFFECT.ARCHIVE_IDLE_AGENTS,
        TASK_MOVE_EFFECT.SETTLE_INBOX,
      ],
    },
  },
  [TASK_MOVER.WORK]: {
    [TASK_STANDING.OPEN]: { [TASK_STANDING.OPEN]: [], [TASK_STANDING.SETTLED]: [] },
    [TASK_STANDING.SETTLED]: { [TASK_STANDING.OPEN]: [], [TASK_STANDING.SETTLED]: [] },
  },
} as const satisfies Record<
  TaskMover,
  Record<TaskStanding, Record<TaskStanding, readonly TaskMoveEffect[]>>
>;

/** Which side of settled a task standing in `status` is on. */
function standingOf(status: TaskStatus): TaskStanding {
  return isTaskSettled(status) ? TASK_STANDING.SETTLED : TASK_STANDING.OPEN;
}

/** One status move whose row its writer already wrote (`statusColumnsOf`): from where, at which stamp, to where, by whom. */
interface TaskStatusMove<R> {
  readonly taskId: string;
  readonly mover: TaskMover;
  readonly from: TaskStatus;
  /** The row's `completedAt` before the move, the standing settle's stamp; null where it stood open. */
  readonly finishedAt: Date | null;
  readonly to: TaskStatus;
  readonly now: Date;
  readonly doneArchive?: TaskDoneArchive<R> | undefined;
}

/**
 * The effects of a status move (`TASK_MOVE_EFFECTS`), run inside the
 * transaction that wrote its row, and the agents it archived. Note that the
 * agents move before `beforeItems` runs and the items after it, because the
 * write locks each agent's conversation before its row and agent rows before
 * item rows, in the order an archive does; a writer that moves agents or
 * items of its own hands that as `beforeItems`.
 */
const taskStatusMoved = Effect.fnUntraced(function* <R, E2, R2>(
  move: TaskStatusMove<R>,
  beforeItems: Effect.Effect<void, E2, R2>,
) {
  const effects: readonly TaskMoveEffect[] =
    TASK_MOVE_EFFECTS[move.mover][standingOf(move.from)][standingOf(move.to)];

  const { taskId, finishedAt, doneArchive, now } = move;

  if (effects.includes(TASK_MOVE_EFFECT.BRING_BACK_AGENTS) && finishedAt !== null) {
    yield* broughtBackWithTask(taskId, finishedAt);
  }

  const archived =
    effects.includes(TASK_MOVE_EFFECT.ARCHIVE_IDLE_AGENTS) && doneArchive !== undefined
      ? yield* archivedIdleWithTask(taskId, undefined, doneArchive, now)
      : [];

  yield* beforeItems;

  if (effects.includes(TASK_MOVE_EFFECT.SETTLE_INBOX)) {
    yield* settleTaskInboxItems(taskId, move.to, now);
  }

  // An archived agent's asks the task's settle left open settle with its archive.
  yield* settleAgentInboxItems(
    archived.map(({ id }) => id),
    now,
  );

  return archived;
});

/**
 * Changes the task, a new name with its document's heading, a repository or
 * none, pinned or not, read or not, its workspace, where it stands, and answers it as
 * changed, or nothing where the account reaches no such task. The changes
 * arrive already read under the wire's rules, and a repository already
 * confirmed reachable; a move runs the caller's guard under the row's lock
 * on the repository the task will name once it lands. A change is
 * not a save: the document's `updatedAt` and the list's order stand. The pin
 * and the read mark are the account's own and no other member's. A task no one is assigned to
 * that the change moves into progress is assigned to the account, unless the
 * change names an assignee of its own or `assignsMover` is false. A task
 * moved to another workspace lets its Manager go unless the change names one
 * there (`managerAdmitted`). A change that moves the task to Done
 * or Canceled settles its open inbox items, and one that moves it off them
 * to work again leaves those items settled (`inbox-settle.ts`).
 *
 * Where the caller hands `doneArchive`, a change that moves the task to Done
 * or Canceled records the archiver given as who moved it there, and archives
 * with it, at its finish's stamp, every standing agent the guard reads idle,
 * as that archiver, the archiving agent itself left standing; it and one
 * still at work stand, and are archived as their turns end while the task
 * still stands so (`archiveAgentOfDoneTask`). A move there without one
 * records no one, and archives nothing then or later. Any change that moves the task off Done or
 * Canceled brings back every agent that move archived with it, and no other.
 */
export function updateTask<E = never, R = never, RA = never>(
  userId: string,
  taskId: string,
  changes: TaskChanges,
  moveGuard?: TaskMoveGuard<E, R>,
  doneArchive?: TaskDoneArchive<RA>,
): Effect.Effect<
  Option.Option<Task>,
  TaskStoreFailure | TaskAssigneeNotMember | TaskManagerRefused | TaskTreeRepositoryLocked | E,
  DatabaseServices | R | RA
> {
  return Effect.map(
    updateTaskCommitted(userId, taskId, changes, moveGuard, doneArchive),
    Option.map((updated) => updated.task),
  );
}

/**
 * A task changed, as `updateTask` changes one, the transaction the change
 * committed in, read from the write that changed the row or the reader's pin,
 * none where the change wrote neither, and the agents its move to Done or
 * Canceled archived, which the caller lets go of as an archive by hand does.
 */
export function updateTaskCommitted<E = never, R = never, RA = never>(
  userId: string,
  taskId: string,
  changes: TaskChanges,
  moveGuard?: TaskMoveGuard<E, R>,
  doneArchive?: TaskDoneArchive<RA>,
): Effect.Effect<
  Option.Option<TaskChanged>,
  TaskStoreFailure | TaskAssigneeNotMember | TaskManagerRefused | TaskTreeRepositoryLocked | E,
  DatabaseServices | R | RA
> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const locked = yield* lockTask({ userId, taskId });

        if (Option.isNone(locked)) return Option.none();

        if (changes.repository !== undefined) {
          yield* treeRepositoryHeld(locked.value, changes.repository);
        }

        if (changes.organizationId !== undefined && moveGuard !== undefined) {
          yield* moveGuard(
            changes.repository === undefined ? locked.value.repository : changes.repository,
          );
        }

        const now = yield* DateTime.nowAsDate;

        const pinned =
          changes.pinned === undefined
            ? Option.none()
            : yield* pinAsAsked(userId, taskId, changes.pinned, changes.pinPosition, now);

        const marked =
          changes.readMark === undefined
            ? Option.none()
            : yield* markAsAsked(userId, taskId, changes.readMark, now);

        const moved =
          changes.organizationId !== undefined &&
          changes.organizationId !== locked.value.organizationId;

        // A task moved to another workspace takes the next number there; its old one is never handed out again.
        const movedNumber = moved ? yield* nextTaskNumber(changes.organizationId) : undefined;

        // The number it leaves behind still opens it, as a link written with it names it.
        if (moved) {
          yield* forwardTaskNumber({
            organizationId: locked.value.organizationId,
            number: locked.value.number,
            taskId,
          });
        }

        const landsIn = moved ? changes.organizationId : locked.value.organizationId;
        // The assignee the task already names in its own workspace passes, a member who left among them.
        const kept = !moved && changes.assigneeId === locked.value.assigneeId;

        if (!kept) yield* assigneeAdmitted(changes.assigneeId, landsIn);

        // The Manager the task already names in its own workspace passes, one archived since among them.
        const managerKept = !moved && changes.managerAgentId === locked.value.managerAgentId;

        if (!managerKept) yield* managerAdmitted(changes.managerAgentId, landsIn);

        // A Manager stands in its own workspace, so a task moved out of it is under none unless the change names one.
        const unmanaged =
          moved && changes.managerAgentId === undefined && locked.value.managerAgentId !== null;

        // A task moved where its assignee is no member goes unassigned rather than assigned to someone who cannot read it.
        const unassigned =
          moved &&
          changes.assigneeId === undefined &&
          locked.value.assigneeId !== null &&
          !(yield* isWorkspaceMember(locked.value.assigneeId, landsIn));

        // A task no one is on is its mover's once it moves into progress, as Linear's start assigns;
        // an assignee the change names wins, and one taken off a task already in progress stays off.
        const startedBy =
          changes.assignsMover !== false &&
          changes.assigneeId === undefined &&
          changes.status === TASK_STATUS.IN_PROGRESS &&
          locked.value.status !== TASK_STATUS.IN_PROGRESS &&
          locked.value.assigneeId === null &&
          (!moved || (yield* isWorkspaceMember(userId, landsIn)));

        const managed = unmanaged ? { ...changes, managerAgentId: null } : changes;

        const columns = columnChangesOf(
          unassigned
            ? { ...managed, assigneeId: null }
            : startedBy
              ? { ...managed, assigneeId: userId }
              : managed,
          locked.value,
          now,
          movedNumber,
          doneArchive?.archivedBy,
        );

        // A change that names only a pin writes nothing of the row, and an update with nothing to set is no statement.
        const { txid: written, ...row } =
          Object.keys(columns).length === 0
            ? { ...locked.value, txid: undefined }
            : yield* applyChanges({ userId, taskId, ...columns }).pipe(
                // The row is held under this transaction's lock, so an update that missed it is the database breaking its own contract.
                Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
              );

        const txid =
          written ?? Option.getOrUndefined(pinned)?.txid ?? Option.getOrUndefined(marked)?.txid;

        // A new assignee follows the task with their machines on; the one before keeps following with theirs off.
        if (columns.assigneeId !== undefined) {
          yield* followReassignedTask({
            taskId,
            assigneeId: columns.assigneeId,
            previousAssigneeId: locked.value.assigneeId,
          });
        }

        // A task moved to another workspace takes its agents and items with it, and leaves its sections and blocks.
        const followed = Effect.gen(function* () {
          if (changes.organizationId === undefined) return;
          yield* followingAgentsAndInbox(taskId, row.organizationId);

          if (row.organizationId !== locked.value.organizationId) {
            yield* leaveSections(taskId);
            yield* leaveTaskBlocks(taskId);
          }
        });

        const archived: readonly TaskArchivedAgent[] =
          columns.status === undefined
            ? yield* Effect.as(followed, [])
            : yield* taskStatusMoved(
                {
                  taskId,
                  mover: TASK_MOVER.HAND,
                  from: locked.value.status,
                  finishedAt: locked.value.completedAt,
                  to: columns.status,
                  now,
                  doneArchive,
                },
                followed,
              );

        const changed = yield* taskOf(userId, row);
        const statusMoved = columns.status !== undefined;

        return Option.some(
          txid === undefined
            ? { task: changed, archived, statusMoved }
            : { task: changed, txid, archived, statusMoved },
        );
      }),
    ),
  );
}

/** The row's parent column written as asked, and the row answered as changed; the row as it stands, with no transaction, where the parent stood so already. */
const parentWritten = (
  userId: string,
  row: TaskRow,
  parentTaskId: string | null,
): TaskStoreEffect<TaskCommitted<Task>> =>
  Effect.gen(function* () {
    if (row.parentTaskId === parentTaskId) return { task: yield* taskOf(userId, row) };

    const { txid, ...changed } = yield* applyChanges({ userId, taskId: row.id, parentTaskId }).pipe(
      // The row is held under this transaction's lock, so an update that missed it is the database breaking its own contract.
      Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
    );

    return { task: yield* taskOf(userId, changed), txid };
  });

/**
 * Makes the task the child of the parent named, or a task at the top with
 * null, and answers it as changed with the transaction the change committed
 * in, none where the parent stood so already; nothing where the account
 * reaches no such task. The parent must be one the account reaches in the
 * child's workspace (`TaskParentUnreached`), work in the child's repository
 * (`TaskParentRepositoryDiffers`), since a child always works in its
 * parent's, and be neither the task nor one of its descendants
 * (`TaskParentCycle`); where its agents run stays the child's own. Both
 * rows are held for update, in id order, and the workspace's parent writes
 * take turns on the lock its block writes take, so no two writes close a
 * loop between them. Clearing the parent always lands for a task reached.
 */
export function setTaskParent(
  userId: string,
  taskId: string,
  parentTaskId: string | null,
): Effect.Effect<
  Option.Option<TaskCommitted<Task>>,
  TaskStoreFailure | TaskParentUnreached | TaskParentRepositoryDiffers | TaskParentCycle,
  DatabaseServices
> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (parentTaskId === null) {
          const locked = yield* lockTask({ userId, taskId });

          if (Option.isNone(locked)) return Option.none();

          return Option.some(yield* parentWritten(userId, locked.value, null));
        }

        if (parentTaskId === taskId) return yield* new TaskParentCycle();
        const rows = yield* lockTaskPair({ userId, taskIds: [taskId, parentTaskId] });
        const child = rows.find((row) => row.id === taskId);

        if (child === undefined) return Option.none();
        const parent = rows.find((row) => row.id === parentTaskId);

        if (parent === undefined || parent.organizationId !== child.organizationId) {
          return yield* new TaskParentUnreached();
        }

        if (!sameRepository(child.repository, parent.repository)) {
          return yield* new TaskParentRepositoryDiffers({ repository: parent.repository });
        }

        // Note that the workspace's parent writes take turns, because two that each close half a loop would each walk past the other's unwritten row.
        yield* client`select pg_advisory_xact_lock(hashtextextended(${child.organizationId}, 0))`;

        if (Option.isSome(yield* findAmongAncestors({ taskId, parentTaskId }))) {
          return yield* new TaskParentCycle();
        }

        return Option.some(yield* parentWritten(userId, child, parentTaskId));
      }),
    ),
  );
}

/**
 * Names a task that still stands as `UNTITLED_TASK_NAME`, as its first
 * coding agent's generated title does; false, and nothing written, where
 * the task has a name of its own or is no task the account reaches. A rename, like `updateTask`'s, is not a save, so the list's
 * order and the document stand.
 */
export function nameUntitledTask(
  userId: string,
  taskId: string,
  name: string,
): TaskStoreEffect<boolean> {
  const named = name.trim();

  if (named.length === 0) return Effect.succeed(false);

  return Effect.map(nameUntitled({ userId, taskId, name: named }), Option.isSome);
}

const assignUnassigned = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: TxidRowSchema,
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .update(task)
        .set({ assigneeId: userId })
        .where(and(reachableTask(userId, taskId), isNull(task.assigneeId)))
        .returning({ txid: CURRENT_TXID }),
    ),
});

/**
 * Assigns a task no one is assigned to the account, as a coding agent it
 * started on the task by hand does, and answers whether it did. A task
 * already assigned, to the account or anyone else, stands as it was, and so
 * does one the account does not reach, which a member alone does; the check
 * and the write are one statement, and like any change it is not a save.
 */
export function assignUnassignedTask(userId: string, taskId: string): TaskStoreEffect<boolean> {
  return Effect.map(assignUnassignedTaskCommitted(userId, taskId), Option.isSome);
}

/** The task assigned, as `assignUnassignedTask` assigns it, and the transaction it committed in; none where it stood as it was. */
export function assignUnassignedTaskCommitted(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<{ readonly txid: string }>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.tap(assignUnassigned({ userId, taskId }), (assigned) =>
        Option.isNone(assigned)
          ? Effect.void
          : followReassignedTask({ taskId, assigneeId: userId, previousAssigneeId: null }),
      ),
    ),
  );
}

/**
 * Moves a task to in progress, as a coding agent started on it or a turn of
 * one starting on it does, and answers whether it moved: one whose work has
 * not begun, in the backlog or to do, and one settled, done or canceled,
 * which the work reopens. A task already in progress, and one the account
 * does not reach, stand as they were, so asking again moves nothing. Like
 * any change it is not a save, so the list's order stands; the row is read
 * under its lock and written in one transaction, and the move does what
 * work's moves do (`TASK_MOVE_EFFECTS`).
 */
export function beginTaskWork(userId: string, taskId: string): TaskStoreEffect<boolean> {
  return Effect.map(beginTaskWorkCommitted(userId, taskId), Option.isSome);
}

/** The task moved to in progress, as `beginTaskWork` moves it, and the transaction it committed in; none where it stood as it was. */
export function beginTaskWorkCommitted(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<{ readonly txid: string }>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const locked = yield* lockTask({ userId, taskId });

        if (Option.isNone(locked) || locked.value.status === TASK_STATUS.IN_PROGRESS) {
          return Option.none();
        }

        const now = yield* DateTime.nowAsDate;

        const { txid } = yield* applyChanges({
          userId,
          taskId,
          ...statusColumnsOf(TASK_STATUS.IN_PROGRESS, now, undefined),
        }).pipe(
          // The row is held under this transaction's lock, so an update that missed it is the database breaking its own contract.
          Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
        );

        yield* taskStatusMoved<never, never, never>(
          {
            taskId,
            mover: TASK_MOVER.WORK,
            from: locked.value.status,
            finishedAt: locked.value.completedAt,
            to: TASK_STATUS.IN_PROGRESS,
            now,
          },
          Effect.void,
        );

        return Option.some({ txid });
      }),
    ),
  );
}

/**
 * Moves a task an automation's run made for itself to Done, as "Archive
 * finished runs" puts the run away (`run-archive.ts`), and answers whether
 * it moved: one still open moves, by no one by hand, and one already Done or
 * Canceled, or one the account does not reach, stands as it was. The row is
 * read under its lock and written in one transaction. Note that the move
 * archives and settles nothing, as a move by hand to Done does, because the
 * run is put away only once every agent of it is archived and holds nothing
 * open in the inbox.
 */
export function finishRunTask(userId: string, taskId: string): TaskStoreEffect<boolean> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const locked = yield* lockTask({ userId, taskId });

        if (Option.isNone(locked) || isTaskSettled(locked.value.status)) return false;
        const now = yield* DateTime.nowAsDate;

        yield* applyChanges({
          userId,
          taskId,
          ...statusColumnsOf(TASK_STATUS.DONE, now, undefined),
        }).pipe(
          // The row is held under this transaction's lock, so an update that missed it is the database breaking its own contract.
          Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
        );

        return true;
      }),
    ),
  );
}

/** Where the task stands and who moved it to Done by hand, its row locked until the caller commits; none where the account reaches no such task. */
const lockDoneBy = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: Schema.Struct({ status: taskStatusSchema, doneBy: ArchivedByColumnSchema }),
  execute: ({ userId, taskId }) =>
    Database.use((db) =>
      db
        .select({ status: task.status, doneBy: task.doneBy })
        .from(task)
        .where(reachableTask(userId, taskId))
        .for("update"),
    ),
});

/**
 * Archives the agent with its task where a member or an agent moved the task
 * to Done or Canceled and the guard reads the agent idle under its conversation's lock,
 * as that move archived the task's idle agents, at this moment and as whoever
 * moved it: what a turn's end asks of an agent still at work when its task
 * moved to Done or Canceled, a move the agent made itself among them. A turn's start
 * takes the task up again (`beginTaskWork`), which clears who moved it, so a
 * Done or Canceled this reads was made while the agent's turn ran. The task is read under
 * its row's lock first, so a move off it at once either lands before, and
 * nothing is archived, or waits and brings the agent back. Answers the agent
 * where it was archived; none otherwise.
 */
export function archiveAgentOfDoneTask<R = never>(
  userId: string,
  taskId: string,
  agentId: string,
  idle: TaskIdleGuard<R>,
): Effect.Effect<readonly TaskArchivedAgent[], TaskStoreFailure, DatabaseServices | R> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const locked = yield* lockDoneBy({ userId, taskId });

        if (Option.isNone(locked) || !isTaskSettled(locked.value.status)) return [];
        const archivedBy = locked.value.doneBy;

        if (archivedBy === null) return [];
        const now = yield* DateTime.nowAsDate;
        const archived = yield* archivedIdleWithTask(taskId, agentId, { archivedBy, idle }, now);
        yield* settleAgentInboxItems(
          archived.map(({ id }) => id),
          now,
        );

        return archived;
      }),
    ),
  );
}

/**
 * Deletes the task, its document, and its coding agents' conversations;
 * false where the account reached no such task. The agents'
 * conversations are read before the delete, because the delete cascades
 * the agent rows that name them.
 *
 * A caller that stopped the task's agents first names the ones it stopped,
 * and the delete fails with `TaskAgentUnstopped` where any other stands. The
 * task's row is locked before the agents are read, so a Start racing the
 * delete either landed its agent before the read, which then refuses, or
 * waits on the lock and finds no task to start on. A caller that stopped
 * the agents itself keeps the lock to these statements: what it does to
 * them, such as retiring their sessions, it does before, and the stopped
 * set re-checked here is what keeps an agent started meanwhile, whose
 * session it never touched, standing. A
 * caller that stopped none itself has every agent of the task, archived
 * ones too, read again under their conversations' locks, so one a message set to work
 * after the caller read it stopped refuses the delete, and runs what it
 * does to them, such as retiring their sessions, under those locks once they
 * read stopped, so a refused delete has touched no session.
 */
export function deleteTask<R = never>(
  userId: string,
  taskId: string,
  guard?: TaskDeleteGuard<R>,
): Effect.Effect<boolean, TaskStoreFailure | TaskAgentUnstopped, DatabaseServices | R> {
  return Effect.map(deleteTaskCommitted(userId, taskId, guard), Option.isSome);
}

/** A task deleted, as `deleteTask` deletes one, and the transaction its row went in; none where the account reached no such task. */
export function deleteTaskCommitted<R = never>(
  userId: string,
  taskId: string,
  guard?: TaskDeleteGuard<R>,
): Effect.Effect<
  Option.Option<{ readonly txid: string }>,
  TaskStoreFailure | TaskAgentUnstopped,
  DatabaseServices | R
> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const locked = yield* lockTask({ userId, taskId });

        if (Option.isNone(locked)) return Option.none();
        const agents = yield* findAgentConversations({ userId, taskId });

        if (guard !== undefined && agents.some(({ id }) => !guard.stoppedAgentIds.has(id))) {
          return yield* new TaskAgentUnstopped();
        }

        const conversationIds = agents.map((agent) => agent.conversationId);

        if (guard?.standing !== undefined) {
          // Note that archived agents are locked and read too, because a message may bring one back meanwhile.
          const standing = yield* lockStandingAgents({ taskId, withArchived: true });

          if (!(yield* guard.standing.standsStopped(standing))) {
            return yield* new TaskAgentUnstopped();
          }

          yield* guard.standing.beforeDelete(conversationIds);
        }

        const removed = yield* removeTask({ userId, taskId });

        if (Option.isNone(removed)) return Option.none();
        yield* deleteConversations(conversationIds);

        return Option.some({ txid: removed.value.txid });
      }),
    ),
  );
}
