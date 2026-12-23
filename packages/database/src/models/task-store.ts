import {
  AGENT_KIND,
  AGENT_MACHINE,
  type AgentMachineKind,
  type FromMessage,
} from "@repo/features/agent-wire";
import {
  type AgentEditTaken,
  type DescriptionAgentEdit,
  descriptionAgentEditSchema,
  withAgentEdit,
} from "@repo/features/description-notes";
import type { DescriptionSectionWriter } from "@repo/features/description-sections";
import { DEVICE_KIND } from "@repo/features/device-agent-wire";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  sameTreeRepository,
} from "@repo/features/github-repositories-wire";
import { managerFaceSchema } from "@repo/features/manager-face";
import { agentName } from "@repo/features/model-label";
import { READ_MARK, type ReadMark } from "@repo/features/read-mark";
import {
  assigneeAfterChange,
  DESCRIPTION_ACTOR,
  type DescriptionEdits,
  type DescriptionLastEdit,
  type DescriptionSectionEdit,
  descriptionEditsSchema,
  isTaskSettled,
  TASK_BLOCK_RELATION,
  TASK_MODE,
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
  taskStartDefaults,
  taskStatusColumns,
  taskStatusSchema,
  UNKNOWN_AGENT_LABEL,
  UNTITLED_TASK_NAME,
} from "@repo/features/task-wire";
import { and, desc, eq, gte, inArray, isNull, ne, type SQL, sql } from "drizzle-orm";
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
import { attachment, descriptionComment, descriptionCommentThread } from "../schemas/attachment.js";
import { inboxItem } from "../schemas/inbox.js";
import { conversations } from "../schemas/storage.js";
import { task, taskNumberCounter } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { taskPin } from "../schemas/task-pin.js";
import { taskRead } from "../schemas/task-read.js";
import { taskSectionEntry } from "../schemas/task-section.js";
import { VISIBILITY, type Visibility } from "../storage-vocabulary.js";
import { agentAutomationNameSql } from "./agent-name.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { ArchivedByColumnSchema, FromMessageColumnSchema, InstantColumnSchema } from "./columns.js";
import { deleteConversations } from "./conversation-delete.js";
import { readDescriptionFileTypes } from "./description-attachments.js";
import {
  type DescriptionWriter,
  journalUnmovedEdit,
  readLastEdit,
  readSectionWriters,
  recordRevision,
} from "./description-revisions.js";
import { type Device, devicesNamed } from "./device-store.js";
import { transactionArmingDueChecks } from "./due-checks.js";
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
  AGENT_PRIVATE_MANAGER_ID,
  agentReachableBy,
  agentReadableBy,
  isManagerMember,
  isWorkspaceMember,
  reachableTask,
  readAccountNames,
  TASK_IS_PRIVATE,
  TASK_PRIVATE_MANAGER_ID,
  taskReachableBy,
} from "./workspace-store.js";
import { writeReceiptKept } from "./write-receipts.js";

export type TaskStoreFailure = StoreFailure;

export type TaskStoreEffect<A> = Effect.Effect<A, TaskStoreFailure, DatabaseServices>;

export class TaskAssigneeNotMember extends Data.TaggedError("TaskAssigneeNotMember") {}

export class TaskManagerRefused extends Data.TaggedError("TaskManagerRefused") {}

export class TaskTreeRepositoryLocked extends Data.TaggedError("TaskTreeRepositoryLocked") {}

export class TaskParentUnreached extends Data.TaggedError("TaskParentUnreached") {}

export class TaskParentRepositoryDiffers extends Data.TaggedError("TaskParentRepositoryDiffers")<{
  readonly repository: string | null;
}> {}

export class TaskParentCycle extends Data.TaggedError("TaskParentCycle") {}

export class TaskIdTaken extends Data.TaggedError("TaskIdTaken") {}

export class TaskAgentUnstopped extends Data.TaggedError("TaskAgentUnstopped") {}

export interface TaskDeleteGuard<R = never> {
  readonly stoppedAgentIds: ReadonlySet<string>;
  readonly standing?: TaskStandingGuard<R>;
}

interface TaskStandingGuard<R> {
  readonly standsStopped: (
    agents: readonly TaskStandingAgent[],
  ) => Effect.Effect<boolean, StoreFailure, R>;
  readonly beforeDelete: (
    conversationIds: readonly string[],
  ) => Effect.Effect<void, StoreFailure, R>;
}

export type TaskMoveGuard<E, R> = (repository: string | null) => Effect.Effect<void, E, R>;

export type TaskStandingAgent = typeof TaskStandingAgentSchema.Type;

type TaskIdleGuard<R> = (
  agents: readonly TaskStandingAgent[],
) => Effect.Effect<ReadonlySet<string>, StoreFailure, R>;

export interface TaskDoneArchive<R> {
  readonly archivedBy: StoredArchive;
  readonly idle: TaskIdleGuard<R>;
}

export type TaskArchivedAgent = typeof TaskArchivedAgentSchema.Type;

export interface LabeledAgentEdit extends DescriptionAgentEdit {
  readonly label: string;
}

export interface StoredTask {
  readonly task: Task;
  readonly ownerId: string | null;
  readonly githubAccess: GitHubAccess;
  readonly isPrivate: boolean;
  readonly privateManagerId: string | null;
  readonly text: string;
  readonly agentEdits: readonly LabeledAgentEdit[];
  readonly saved: boolean;
  readonly sectionWriters: readonly DescriptionSectionWriter[];
  readonly brief: string | undefined;
}

export interface NewTask {
  readonly organizationId: string;
  readonly name?: string;
  readonly repository?: string | null;
  readonly githubAccess?: GitHubAccess;
  readonly brief?: string;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly assigneeId?: string;
  readonly managerAgentId?: string;
  readonly inheritedManagerAgentId?: string;
  readonly origin?: TaskOrigin;
  readonly fromMessage?: FromMessage;
  readonly parentTaskId?: string;
  readonly text?: string;
  readonly viaClientId?: string | undefined;
}

export interface TaskChanges {
  readonly name?: string;
  readonly organizationId?: string;
  readonly repository?: string | null;
  readonly githubAccess?: GitHubAccess;
  readonly pinned?: boolean;
  readonly pinPosition?: string;
  readonly readMark?: ReadMark;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly assigneeId?: string | null;
  readonly managerAgentId?: string | null;
  readonly assignsMover?: boolean;
}

const GitHubAccessSchema = Schema.Literals(Object.values(GITHUB_ACCESS));

const MachineSchema = Schema.Literals(Object.values(AGENT_MACHINE));

function newestAgentColumn<T>(column: typeof agentTable.machine | typeof agentTable.deviceId) {
  const newest = queryBuilder
    .select({ value: column })
    .from(agentTable)
    .where(eq(agentTable.taskId, task.id))
    .orderBy(desc(agentTable.createdAt), desc(agentTable.id))
    .limit(1);

  return sql<T | null>`(${newest})`;
}

const TaskCreatorActorSchema = Schema.Literals([
  DESCRIPTION_ACTOR.DEVELOPER,
  DESCRIPTION_ACTOR.AGENT,
]);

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

const TASK_COLUMNS = {
  ...TASK_SUMMARY_COLUMNS,
  agentEdits: task.agentEdits,
  description: task.description,
  descriptionEdits: task.descriptionEdits,
  brief: task.brief,
  isPrivate: TASK_IS_PRIVATE,
  privateManagerId: TASK_PRIVATE_MANAGER_ID,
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
  machine: Schema.NullOr(MachineSchema),
  deviceId: Schema.NullOr(Schema.String),
  parentTaskId: Schema.NullOr(Schema.String),
  mode: taskModeSchema,
  completedAt: Schema.NullOr(InstantColumnSchema),
  createdAt: InstantColumnSchema,
  updatedAt: InstantColumnSchema,
});

type TaskSummaryRow = typeof TaskSummaryRowSchema.Type;

const ReaderPinSchema = Schema.Struct({
  pinnedAt: InstantColumnSchema,
  pinPosition: Schema.NullOr(Schema.String),
});

type ReaderPin = typeof ReaderPinSchema.Type;

const ReaderMarkSchema = Schema.Struct({
  readThrough: InstantColumnSchema,
  markedUnread: Schema.Boolean,
});

type ReaderMark = typeof ReaderMarkSchema.Type;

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
  description: Schema.String,
  descriptionEdits: Schema.NullOr(descriptionEditsSchema),
  brief: Schema.NullOr(Schema.String),
  isPrivate: Schema.Boolean,
  privateManagerId: Schema.NullOr(Schema.String),
});

type TaskRow = typeof TaskRowSchema.Type;

const TaskKeySchema = Schema.Struct({ userId: Schema.String, taskId: Schema.String });

const TaskIdRowSchema = Schema.Struct({ id: Schema.String });

function readersPin(userId: string): SQL | undefined {
  return and(eq(taskPin.taskId, task.id), eq(taskPin.userId, userId));
}

function readersMark(userId: string): SQL | undefined {
  return and(eq(taskRead.taskId, task.id), eq(taskRead.userId, userId));
}

const READER_MARK_COLUMNS = {
  readThrough: sql<Date>`coalesce(${taskRead.readThrough}, ${task.readThrough}, ${task.createdAt})`,
  markedUnread: sql<boolean>`coalesce(${taskRead.markedUnread}, false)`,
};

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

function journaledEdit(edit: LabeledAgentEdit): DescriptionLastEdit {
  return {
    actor: DESCRIPTION_ACTOR.AGENT,
    label: edit.label,
    agentId: edit.agentId,
    at: edit.at,
    duringCall: false,
  };
}

const sameEdits = Schema.toEquivalence(descriptionEditsSchema);

const keepDescriptionEdits = SqlSchema.void({
  Request: Schema.Struct({
    taskId: Schema.String,
    savedAt: Schema.Date,
    edits: descriptionEditsSchema,
  }),
  execute: ({ taskId, savedAt, edits }) =>
    Database.use((db) =>
      db
        .update(task)
        .set({ descriptionEdits: edits })
        .where(
          and(
            eq(task.id, taskId),
            sql`date_trunc('milliseconds', ${task.updatedAt}) = ${savedAt.toISOString()}::timestamptz`,
          ),
        ),
    ),
});

function descriptionEditsOf(read: Task): DescriptionEdits {
  const { fileTypes, agentEdits, lastEdit, sectionEdits } = read;

  return {
    ...(fileTypes === undefined ? undefined : { fileTypes }),
    ...(agentEdits === undefined ? undefined : { agentEdits }),
    ...(lastEdit === undefined ? undefined : { lastEdit }),
    ...(sectionEdits === undefined ? undefined : { sectionEdits }),
  };
}

function editsKept(row: TaskRow, read: Task): TaskStoreEffect<void> {
  const edits = descriptionEditsOf(read);

  return row.descriptionEdits !== null && sameEdits(row.descriptionEdits, edits)
    ? Effect.void
    : keepDescriptionEdits({ taskId: row.id, savedAt: row.updatedAt, edits });
}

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

    const described: Task = {
      ...summary,
      agentEdits: agentEdits.map(({ agentId, label, at }) => ({ agentId, label, at })),
      ...(Option.isSome(lastEdit) ? { lastEdit: lastEdit.value } : undefined),
      description: { body: row.description, assumptions: [] },
      ...(Object.keys(read.fileTypes).length === 0 ? undefined : { fileTypes: read.fileTypes }),
      sectionEdits: sectionWriters.map((writer) => sectionEditOf(writer, labels)),
      ...Option.getOrUndefined(read.blocks),
    };

    yield* editsKept(row, described);

    return {
      task: described,
      ownerId: row.userId,
      githubAccess: row.githubAccess,
      isPrivate: row.isPrivate,
      privateManagerId: row.privateManagerId,
      text: row.description,
      agentEdits,
      saved: row.updatedAt.getTime() > row.createdAt.getTime(),
      sectionWriters,
      brief: row.brief ?? undefined,
    };
  });
}

function taskOf(userId: string, row: TaskRow): TaskStoreEffect<Task> {
  return Effect.map(storedTaskOf(userId, row), (stored) => stored.task);
}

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

function devicesOf(rows: readonly TaskSummaryRow[]): TaskStoreEffect<ReadonlyMap<string, Device>> {
  return devicesNamed(
    rows.flatMap((row) =>
      row.machine !== AGENT_MACHINE.DEVICE || row.deviceId === null ? [] : [row.deviceId],
    ),
  );
}

type RunsOn = { readonly runsOn?: TaskRunsOn };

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
              kind: DEVICE_KIND.HOST,
              platform: found.platform,
              seenAt: found.lastSeenAt.getTime(),
            },
          }),
    },
  };
}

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

function managerOf(row: TaskSummaryRow, managers: SeenManagers): Managed {
  const seen = row.managerAgentId === null ? undefined : managers.get(row.managerAgentId);

  return seen === undefined ? {} : { manager: seen };
}

type Origin = { readonly origin?: TaskOrigin };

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
  visibility: Schema.Literals(Object.values(VISIBILITY)),
  creatorActor: TaskCreatorActorSchema,
  creatorAgentId: Schema.NullOr(Schema.String),
  fromMessage: FromMessageColumnSchema,
  repository: Schema.NullOr(Schema.String),
  githubAccess: GitHubAccessSchema,
  parentTaskId: Schema.NullOr(Schema.String),
  description: Schema.String,
  brief: Schema.NullOr(Schema.String),
  now: Schema.Date,
});

function statusColumnsOf(status: TaskStatus, now: Date, doneBy: StoredArchive | undefined) {
  return {
    ...taskStatusColumns(status, now),
    doneBy: isTaskSettled(status) ? (doneBy ?? null) : null,
  };
}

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
    visibility: write.visibility,
    creatorActor: write.creatorActor,
    creatorAgentId: write.creatorAgentId,
    fromMessage: write.fromMessage,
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

function nextTaskNumber(organizationId: string): TaskStoreEffect<number> {
  return takeTaskNumber(organizationId).pipe(
    Effect.map((taken) => taken.lastNumber),
    Effect.catchTag("NoSuchElementError", Effect.die),
  );
}

const findTasks = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, workspaceId: Schema.optionalKey(Schema.String) }),
  Result: TaskListRowSchema,
  execute: ({ userId, workspaceId }) =>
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
        .where(
          and(
            taskReachableBy(userId),
            workspaceId === undefined ? undefined : eq(task.organizationId, workspaceId),
          ),
        )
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
    isPrivate: Schema.Boolean,
    privateManagerId: Schema.NullOr(Schema.String),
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
          isPrivate: TASK_IS_PRIVATE,
          privateManagerId: TASK_PRIVATE_MANAGER_ID,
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
    headSeq: Schema.optionalKey(Schema.Number),
    now: Schema.Date,
  }),
  Result: TaskRowSchema,
  execute: ({ userId, taskId, text, agentEdits, headSeq, now }) =>
    Database.use((db) =>
      db
        .update(task)
        .set({
          description: text,
          ...(agentEdits === undefined ? undefined : { agentEdits }),
          ...(headSeq === undefined ? undefined : { headSeq }),
          updatedAt: now,
        })
        .where(reachableTask(userId, taskId))
        .returning(TASK_COLUMNS),
    ),
});

const pointAtRevision = SqlSchema.void({
  Request: Schema.Struct({ taskId: Schema.String, headSeq: Schema.Number }),
  execute: ({ taskId, headSeq }) =>
    Database.use((db) => db.update(task).set({ headSeq }).where(eq(task.id, taskId))),
});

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

const treeRepositoryHeld = Effect.fnUntraced(function* (
  locked: Pick<TaskRow, "id" | "repository" | "parentTaskId">,
  asked: string | null,
): Effect.fn.Return<void, TaskStoreFailure | TaskTreeRepositoryLocked, DatabaseServices> {
  if (sameTreeRepository(asked, locked.repository)) return;

  const inTree =
    locked.parentTaskId !== null || Option.isSome(yield* hasChildren({ taskId: locked.id }));

  if (inTree) return yield* new TaskTreeRepositoryLocked();
});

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

const readTaskRow = SqlSchema.findOneOption({
  Request: TaskKeySchema,
  Result: TaskRowSchema,
  execute: ({ userId, taskId }) =>
    Database.use((db) => db.select(TASK_COLUMNS).from(task).where(reachableTask(userId, taskId))),
});

export function checkTreeRepository(
  userId: string,
  taskId: string,
  asked: string | null,
): Effect.Effect<void, TaskStoreFailure | TaskTreeRepositoryLocked, DatabaseServices> {
  return Effect.flatMap(readTaskRow({ userId, taskId }), (row) =>
    Option.isNone(row) ? Effect.void : treeRepositoryHeld(row.value, asked),
  );
}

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

const renameStanding = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    taskId: Schema.String,
    standing: Schema.String,
    name: Schema.String,
  }),
  Result: TaskIdRowSchema,
  execute: ({ userId, taskId, standing, name }) =>
    Database.use((db) =>
      db
        .update(task)
        .set({ name })
        .where(and(reachableTask(userId, taskId), eq(task.name, standing)))
        .returning({ id: task.id }),
    ),
});

const insertOf = (
  userId: string,
  started: NewTask & { readonly id?: string; readonly visibility: Visibility },
) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const defaults = taskStartDefaults(started);
    const brief = started.brief?.trim() ?? "";

    return {
      ...(started.id === undefined ? undefined : { id: started.id }),
      userId,
      organizationId: started.organizationId,
      name: defaults.name,
      repository: defaults.repository,
      githubAccess: started.githubAccess ?? GITHUB_ACCESS.APP,
      parentTaskId: started.parentTaskId ?? null,
      description: started.text ?? "",
      brief: brief.length > 0 ? brief : null,
      mode: TASK_MODE.AGENT,
      status: defaults.status,
      priority: defaults.priority,
      assigneeId: defaults.assigneeId,
      managerAgentId: defaults.managerAgentId,
      visibility: started.visibility,
      creatorActor: started.origin?.actor ?? DESCRIPTION_ACTOR.DEVELOPER,
      creatorAgentId: started.origin?.agentId ?? null,
      fromMessage: started.fromMessage ?? null,
      number: yield* nextTaskNumber(started.organizationId),
      now,
    };
  });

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
  Request: Schema.Struct({
    userId: Schema.String,
    agentId: Schema.String,
    organizationId: Schema.String,
  }),
  Result: Schema.Struct({ privateManagerId: Schema.NullOr(Schema.String) }),
  execute: ({ userId, agentId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ privateManagerId: AGENT_PRIVATE_MANAGER_ID })
        .from(agentTable)
        .where(
          and(
            eq(agentTable.id, agentId),
            eq(agentTable.kind, AGENT_KIND.MANAGER),
            isNull(agentTable.taskId),
            eq(agentTable.organizationId, organizationId),
            isNull(agentTable.archivedAt),
            agentReadableBy(userId),
          ),
        ),
    ),
});

export function managerAdmitted(
  userId: string,
  managerAgentId: string | null | undefined,
  organizationId: string,
): Effect.Effect<string | null, TaskStoreFailure | TaskManagerRefused, DatabaseServices> {
  if (managerAgentId === undefined || managerAgentId === null) return Effect.succeed(null);

  return Effect.flatMap(
    findAdmittedManager({ userId, agentId: managerAgentId, organizationId }),
    (found) =>
      Option.isSome(found)
        ? Effect.succeed(found.value.privateManagerId)
        : Effect.fail(new TaskManagerRefused()),
  );
}

const findParentStanding = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({
    isPrivate: Schema.Boolean,
    privateManagerId: Schema.NullOr(Schema.String),
  }),
  execute: (taskId) =>
    Database.use((db) =>
      db
        .select({ isPrivate: TASK_IS_PRIVATE, privateManagerId: TASK_PRIVATE_MANAGER_ID })
        .from(task)
        .where(eq(task.id, taskId)),
    ),
});

function privateAssigneeAdmitted(
  assigneeId: string | null | undefined,
  privateManagerId: string | null,
): Effect.Effect<void, TaskStoreFailure | TaskAssigneeNotMember, DatabaseServices> {
  if (assigneeId === undefined || assigneeId === null || privateManagerId === null) {
    return Effect.void;
  }

  return Effect.flatMap(isManagerMember(assigneeId, privateManagerId), (member) =>
    member ? Effect.void : Effect.fail(new TaskAssigneeNotMember()),
  );
}

function onSameSide(
  standing: { readonly isPrivate: boolean; readonly privateManagerId: string | null },
  privateManagerId: string | null,
): boolean {
  return standing.isPrivate
    ? standing.privateManagerId !== null && standing.privateManagerId === privateManagerId
    : privateManagerId === null;
}

function startAdmitted<T extends NewTask>(
  userId: string,
  started: T,
): Effect.Effect<
  T & { readonly visibility: Visibility },
  TaskStoreFailure | TaskAssigneeNotMember | TaskManagerRefused,
  DatabaseServices
> {
  return Effect.gen(function* () {
    const { organizationId, managerAgentId, inheritedManagerAgentId } = started;
    yield* assigneeAdmitted(started.assigneeId, organizationId);
    const asked = yield* managerAdmitted(userId, managerAgentId, organizationId);

    const inherited =
      managerAgentId !== undefined || inheritedManagerAgentId === undefined
        ? Option.none()
        : yield* findAdmittedManager({ userId, agentId: inheritedManagerAgentId, organizationId });

    const privateManagerId = Option.isSome(inherited) ? inherited.value.privateManagerId : asked;

    const parent =
      started.parentTaskId === undefined
        ? Option.none()
        : yield* findParentStanding(started.parentTaskId);

    if (Option.isSome(parent) && !onSameSide(parent.value, privateManagerId)) {
      return yield* new TaskManagerRefused();
    }

    yield* privateAssigneeAdmitted(started.assigneeId, privateManagerId);

    return {
      ...started,
      ...(Option.isSome(inherited) ? { managerAgentId: inheritedManagerAgentId } : undefined),
      visibility: privateManagerId === null ? VISIBILITY.PUBLIC : VISIBILITY.PRIVATE,
    };
  });
}

export interface TaskCommitted<A> {
  readonly task: A;
  readonly txid?: string;
}

interface TaskReassigned {
  readonly from: string | null;
  readonly to: string | null;
}

export interface TaskChanged extends TaskCommitted<Task> {
  readonly archived: readonly TaskArchivedAgent[];
  readonly statusMoved: boolean;
  readonly managerMoved: boolean;
  readonly workspaceMoved: boolean;
  readonly reassigned?: TaskReassigned;
}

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

function startedValues(
  userId: string,
  started: NewTask & { readonly id?: string },
  holding: readonly string[],
) {
  return Effect.gen(function* () {
    const values = yield* insertOf(userId, yield* startAdmitted(userId, started));

    if (holding.length > 0) yield* lockTasksForBlocks(userId, holding);

    return values;
  });
}

function recordStartText(userId: string, row: TaskRow, started: NewTask): TaskStoreEffect<void> {
  if (row.description === "") return Effect.void;

  return Effect.flatMap(
    recordRevision({
      taskId: row.id,
      writer: started.origin ?? { actor: DESCRIPTION_ACTOR.DEVELOPER },
      userId,
      before: "",
      after: row.description,
      changes: 1,
      savedBefore: Option.none(),
      viaClientId: started.viaClientId,
    }),
    ({ seq }) => pointAtRevision({ taskId: row.id, headSeq: seq }),
  );
}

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
          Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
        );

        yield* followStartedTask({
          taskId: row.id,
          starterId: userId,
          assigneeId: row.assigneeId,
          creatorActor: row.creatorActor,
        });
        yield* recordStartText(userId, row, started);
        yield* writeReceiptKept;

        return { task: yield* storedTaskOf(userId, row), txid };
      }),
    ),
  );
}

export interface TaskStartCommitted extends TaskCommitted<StoredTask> {
  readonly made: boolean;
}

function ownTaskOf(
  userId: string,
  task: StoredTask,
): Effect.Effect<TaskStartCommitted, TaskIdTaken> {
  return task.ownerId === userId
    ? Effect.succeed({ task, made: false })
    : Effect.fail(new TaskIdTaken());
}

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

        if (Option.isSome(before)) return yield* ownTaskOf(userId, before.value);
        const values = yield* startedValues(userId, started, holding);
        const inserted = yield* insertTaskOnce(values);

        if (Option.isSome(inserted)) {
          const { txid, ...row } = inserted.value;
          yield* followStartedTask({
            taskId: row.id,
            starterId: userId,
            assigneeId: row.assigneeId,
            creatorActor: row.creatorActor,
          });
          yield* recordStartText(userId, row, started);
          yield* writeReceiptKept;

          return { task: yield* storedTaskOf(userId, row), txid, made: true };
        }

        const raced = yield* readTask(userId, started.id);

        if (Option.isNone(raced)) return yield* new TaskIdTaken();

        return yield* ownTaskOf(userId, raced.value);
      }),
    ),
  );
}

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
        const values = yield* insertOf(userId, yield* startAdmitted(userId, started));
        const row = yield* insertTaskOnce(values);

        if (Option.isSome(row)) {
          const { id: taskId, assigneeId, creatorActor } = row.value;
          yield* followStartedTask({ taskId, starterId: userId, assigneeId, creatorActor });
          yield* recordStartText(userId, row.value, started);
        }

        return yield* Effect.transposeOption(Option.map(row, (made) => taskOf(userId, made)));
      }),
    ),
  );
}

export function listTasks(
  userId: string,
  workspaceId?: string,
): TaskStoreEffect<readonly TaskSummary[]> {
  return Effect.gen(function* () {
    const rows = yield* findTasks(workspaceId === undefined ? { userId } : { userId, workspaceId });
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

export function readTask(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<StoredTask>> {
  return Effect.flatMap(findTask({ userId, taskId }), (found) =>
    Effect.transposeOption(Option.map(found, (row) => storedTaskOf(userId, row))),
  );
}

export function readTaskDescription(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<Task>> {
  return Effect.flatMap(findTask({ userId, taskId }), (found) =>
    Effect.transposeOption(Option.map(found, (row) => taskOf(userId, row))),
  );
}

export function readTaskWorkspace(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(
    findTaskWorkspace({ userId, taskId }),
    Option.map((row) => row.organizationId),
  );
}

export interface TaskHeader {
  readonly workspaceId: string;
  readonly ownerId: string | null;
  readonly name: string;
  readonly repository: string | null;
  readonly status: TaskStatus;
  readonly parentTaskId: string | null;
  readonly mode: TaskMode;
  readonly assigneeId: string | null;
  readonly managerAgentId: string | null;
  readonly number: number;
  readonly githubAccess: GitHubAccess;
  readonly isPrivate: boolean;
  readonly privateManagerId: string | null;
}

export function readTaskHeader(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<TaskHeader>> {
  return Effect.map(readTaskHeaders(userId, [taskId]), (headers) =>
    Option.fromUndefinedOr(headers.get(taskId)),
  );
}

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
            isPrivate: row.isPrivate,
            privateManagerId: row.privateManagerId,
          },
        ]),
      ),
  );
}

export function readTaskForUpdate(
  userId: string,
  taskId: string,
): TaskStoreEffect<Option.Option<StoredTask>> {
  return Effect.flatMap(lockTask({ userId, taskId }), (locked) =>
    Effect.transposeOption(Option.map(locked, (row) => storedTaskOf(userId, row))),
  );
}

export interface DescriptionSave {
  readonly userId: string;
  readonly writer: DescriptionWriter;
  readonly text: string;
  readonly changes: number;
  readonly viaClientId: string | undefined;
  readonly agentEdit: AgentEditTaken | undefined;
}

export interface DescriptionSaved {
  readonly task: Task;
  readonly txid: string | undefined;
}

export function saveDescription(
  stored: StoredTask,
  save: DescriptionSave,
): TaskStoreEffect<Option.Option<DescriptionSaved>> {
  return Effect.gen(function* () {
    const { userId, text, agentEdit } = save;
    const taskId = stored.task.id;

    const recorded =
      text === stored.text
        ? undefined
        : yield* recordRevision({
            taskId,
            writer: save.writer,
            userId,
            before: stored.text,
            after: text,
            changes: save.changes,
            savedBefore: stored.saved
              ? Option.some(new Date(stored.task.updatedAt))
              : Option.none(),
            viaClientId: save.viaClientId,
            agentEdit,
          });

    if (recorded === undefined && agentEdit !== undefined) {
      yield* journalUnmovedEdit(taskId, agentEdit);
    }

    const row = yield* replaceText({
      userId,
      taskId,
      text,
      ...(agentEdit === undefined
        ? undefined
        : { agentEdits: withAgentEdit(stored.agentEdits, agentEdit) }),
      ...(recorded === undefined ? undefined : { headSeq: recorded.seq }),
      now: yield* DateTime.nowAsDate,
    });

    return yield* Effect.transposeOption(
      Option.map(row, (saved) =>
        Effect.map(taskOf(userId, saved), (task) => ({ task, txid: recorded?.txid })),
      ),
    );
  });
}

export function saveDescriptionText(
  userId: string,
  taskId: string,
  text: string,
): TaskStoreEffect<Option.Option<Task>> {
  const saved = Effect.gen(function* () {
    const stored = yield* readTaskForUpdate(userId, taskId);

    if (Option.isNone(stored)) return Option.none();

    const written = yield* saveDescription(stored.value, {
      userId,
      writer: { actor: DESCRIPTION_ACTOR.DEVELOPER },
      text,
      changes: 1,
      viaClientId: undefined,
      agentEdit: undefined,
    });

    return Option.map(written, ({ task }) => task);
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(saved));
}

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

const leaveSections = SqlSchema.void({
  Request: Schema.String,
  execute: (taskId) =>
    Database.use((db) => db.delete(taskSectionEntry).where(eq(taskSectionEntry.taskId, taskId))),
});

const followingAgentsAndInbox = Effect.fnUntraced(function* (
  taskId: string,
  organizationId: string,
) {
  yield* Database.use((db) =>
    db
      .update(agentTable)
      .set({ subscriptionId: null })
      .where(and(eq(agentTable.taskId, taskId), ne(agentTable.organizationId, organizationId))),
  );
  yield* Database.use((db) =>
    db.update(agentTable).set({ organizationId }).where(eq(agentTable.taskId, taskId)),
  );
  yield* Database.use((db) =>
    db.update(inboxItem).set({ organizationId }).where(eq(inboxItem.taskId, taskId)),
  );
  yield* Database.use((db) =>
    db.update(attachment).set({ organizationId }).where(eq(attachment.taskId, taskId)),
  );
  yield* Database.use((db) =>
    db
      .update(descriptionCommentThread)
      .set({ workspaceId: organizationId })
      .where(eq(descriptionCommentThread.taskId, taskId)),
  );
  yield* Database.use((db) =>
    db
      .update(descriptionComment)
      .set({ workspaceId: organizationId })
      .where(eq(descriptionComment.taskId, taskId)),
  );
  yield* Database.use((db) =>
    db
      .update(taskPageVersion)
      .set({ workspaceId: organizationId })
      .where(eq(taskPageVersion.taskId, taskId)),
  );
});

const TaskStandingAgentSchema = Schema.Struct({
  id: Schema.String,
  conversationId: Schema.String,
  createdAt: InstantColumnSchema,
  blank: Schema.Boolean,
});

const TaskArchivedAgentSchema = Schema.Struct({
  id: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
});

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

const broughtBackWithTask = Effect.fnUntraced(function* (taskId: string, completedAt: Date) {
  const archived = yield* lockArchivedWithTask({ taskId, since: completedAt });

  if (archived.length === 0) return;
  yield* clearArchives(archived.map(({ id }) => id));
});

const TASK_MOVER = { HAND: "hand", WORK: "work" } as const;

type TaskMover = (typeof TASK_MOVER)[keyof typeof TASK_MOVER];

const TASK_STANDING = { OPEN: "open", SETTLED: "settled" } as const;

type TaskStanding = (typeof TASK_STANDING)[keyof typeof TASK_STANDING];

const TASK_MOVE_EFFECT = {
  BRING_BACK_AGENTS: "bring-back-agents",
  ARCHIVE_IDLE_AGENTS: "archive-idle-agents",
  SETTLE_INBOX: "settle-inbox",
} as const;

type TaskMoveEffect = (typeof TASK_MOVE_EFFECT)[keyof typeof TASK_MOVE_EFFECT];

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

function standingOf(status: TaskStatus): TaskStanding {
  return isTaskSettled(status) ? TASK_STANDING.SETTLED : TASK_STANDING.OPEN;
}

interface TaskStatusMove<R> {
  readonly taskId: string;
  readonly mover: TaskMover;
  readonly from: TaskStatus;
  readonly finishedAt: Date | null;
  readonly to: TaskStatus;
  readonly now: Date;
  readonly doneArchive?: TaskDoneArchive<R> | undefined;
}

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

  yield* settleAgentInboxItems(
    archived.map(({ id }) => id),
    now,
  );

  return archived;
});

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

        const movedNumber = moved ? yield* nextTaskNumber(changes.organizationId) : undefined;

        if (moved) {
          yield* forwardTaskNumber({
            organizationId: locked.value.organizationId,
            number: locked.value.number,
            taskId,
          });
        }

        const landsIn = moved ? changes.organizationId : locked.value.organizationId;
        const kept = !moved && changes.assigneeId === locked.value.assigneeId;

        if (!kept) yield* assigneeAdmitted(changes.assigneeId, landsIn);

        const managerKept = !moved && changes.managerAgentId === locked.value.managerAgentId;

        if (!managerKept && (moved || changes.managerAgentId !== undefined)) {
          const landsUnder = yield* managerAdmitted(userId, changes.managerAgentId, landsIn);

          if (!onSameSide(locked.value, landsUnder)) return yield* new TaskManagerRefused();
        }

        if (!kept) {
          yield* privateAssigneeAdmitted(changes.assigneeId, locked.value.privateManagerId);
        }

        const unmanaged =
          moved && changes.managerAgentId === undefined && locked.value.managerAgentId !== null;

        const membership = moved
          ? {
              moverMember: yield* isWorkspaceMember(userId, landsIn),
              assigneeMember:
                locked.value.assigneeId === null ||
                (yield* isWorkspaceMember(locked.value.assigneeId, landsIn)),
            }
          : undefined;

        const assigneeId = assigneeAfterChange(changes, locked.value, {
          moverId: userId,
          moved: membership,
        });

        const managed = unmanaged ? { ...changes, managerAgentId: null } : changes;

        const columns = columnChangesOf(
          assigneeId === undefined ? managed : { ...managed, assigneeId },
          locked.value,
          now,
          movedNumber,
          doneArchive?.archivedBy,
        );

        const { txid: written, ...row } =
          Object.keys(columns).length === 0
            ? { ...locked.value, txid: undefined }
            : yield* applyChanges({ userId, taskId, ...columns }).pipe(
                Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
              );

        const txid =
          written ?? Option.getOrUndefined(pinned)?.txid ?? Option.getOrUndefined(marked)?.txid;

        if (columns.assigneeId !== undefined) {
          yield* followReassignedTask({
            taskId,
            assigneeId: columns.assigneeId,
            previousAssigneeId: locked.value.assigneeId,
          });
        }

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
        const from = locked.value.assigneeId;

        const managerMoved =
          columns.managerAgentId !== undefined &&
          columns.managerAgentId !== locked.value.managerAgentId;

        const workspaceMoved = row.organizationId !== locked.value.organizationId;

        const reassigned =
          columns.assigneeId === undefined || columns.assigneeId === from
            ? undefined
            : { from, to: columns.assigneeId };

        yield* writeReceiptKept;

        return Option.some({
          task: changed,
          ...(txid === undefined ? undefined : { txid }),
          archived,
          statusMoved,
          managerMoved,
          workspaceMoved,
          ...(reassigned === undefined ? undefined : { reassigned }),
        });
      }),
    ),
  );
}

const parentWritten = (
  userId: string,
  row: TaskRow,
  parentTaskId: string | null,
): TaskStoreEffect<TaskCommitted<Task>> =>
  Effect.gen(function* () {
    if (row.parentTaskId === parentTaskId) return { task: yield* taskOf(userId, row) };

    const { txid, ...changed } = yield* applyChanges({ userId, taskId: row.id, parentTaskId }).pipe(
      Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)),
    );

    return { task: yield* taskOf(userId, changed), txid };
  });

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

        if (
          parent === undefined ||
          parent.organizationId !== child.organizationId ||
          !onSameSide(parent, child.privateManagerId)
        ) {
          return yield* new TaskParentUnreached();
        }

        if (!sameTreeRepository(child.repository, parent.repository)) {
          return yield* new TaskParentRepositoryDiffers({ repository: parent.repository });
        }

        yield* client`select pg_advisory_xact_lock(hashtextextended(${child.organizationId}, 0))`;

        if (Option.isSome(yield* findAmongAncestors({ taskId, parentTaskId }))) {
          return yield* new TaskParentCycle();
        }

        return Option.some(yield* parentWritten(userId, child, parentTaskId));
      }),
    ),
  );
}

export function retitleTaskIf(
  userId: string,
  taskId: string,
  standing: string,
  name: string,
): TaskStoreEffect<boolean> {
  const named = name.trim();

  if (named.length === 0) return Effect.succeed(false);

  return Effect.map(renameStanding({ userId, taskId, standing, name: named }), Option.isSome);
}

export function nameUntitledTask(
  userId: string,
  taskId: string,
  name: string,
): TaskStoreEffect<boolean> {
  return retitleTaskIf(userId, taskId, UNTITLED_TASK_NAME, name);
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

export function beginTaskWork(userId: string, taskId: string): TaskStoreEffect<boolean> {
  return Effect.map(beginTaskWorkCommitted(userId, taskId), Option.isSome);
}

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
        }).pipe(Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)));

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
        }).pipe(Effect.catchTag("NoSuchElementError", (missing) => Effect.die(missing)));

        return true;
      }),
    ),
  );
}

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

export function deleteTask<R = never>(
  userId: string,
  taskId: string,
  guard?: TaskDeleteGuard<R>,
): Effect.Effect<boolean, TaskStoreFailure | TaskAgentUnstopped, DatabaseServices | R> {
  return Effect.map(deleteTaskCommitted(userId, taskId, guard), Option.isSome);
}

export function deleteTaskCommitted<R = never>(
  userId: string,
  taskId: string,
  guard?: TaskDeleteGuard<R>,
): Effect.Effect<
  Option.Option<{ readonly txid: string }>,
  TaskStoreFailure | TaskAgentUnstopped,
  DatabaseServices | R
> {
  return transactionArmingDueChecks(
    Effect.gen(function* () {
      const locked = yield* lockTask({ userId, taskId });

      if (Option.isNone(locked)) return Option.none();
      const agents = yield* findAgentConversations({ userId, taskId });

      if (guard !== undefined && agents.some(({ id }) => !guard.stoppedAgentIds.has(id))) {
        return yield* new TaskAgentUnstopped();
      }

      const conversationIds = agents.map((agent) => agent.conversationId);

      if (guard?.standing !== undefined) {
        const standing = yield* lockStandingAgents({ taskId, withArchived: true });

        if (!(yield* guard.standing.standsStopped(standing))) {
          return yield* new TaskAgentUnstopped();
        }

        yield* guard.standing.beforeDelete(conversationIds);
      }

      const removed = yield* deletingAttachments(removeTask({ userId, taskId }));

      if (Option.isNone(removed)) return Option.none();
      yield* deleteConversations(conversationIds);

      return Option.some({ txid: removed.value.txid });
    }),
  );
}
