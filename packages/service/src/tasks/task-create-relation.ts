import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { recordRevision } from "@repo/database/models/description-revisions";
import {
  addTaskBlock,
  lockTasksForBlocks,
  type TaskBlockAcrossWorkspaces,
  type TaskBlockCycle,
  type TaskBlockPair,
  type TaskBlockSelf,
} from "@repo/database/models/task-block-store";
import {
  createTaskCommitted,
  createTaskCommittedOnce,
  forgetDescriptionEdits,
  type NewTask,
  readTask,
  readTaskHeader,
  setTaskParent,
  type TaskAssigneeNotMember,
  type TaskIdTaken,
  type TaskManagerRefused,
  type TaskParentCycle,
  TaskParentRepositoryDiffers,
  type TaskParentUnreached,
  type TaskStartCommitted,
} from "@repo/database/models/task-store";
import { ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  sameTreeRepository,
} from "@repo/features/github-repositories-wire";
import {
  TASK_CREATE_RELATION_KIND,
  type TaskBlockRelation,
  type TaskCreateRelation,
  taskStartDefaults,
} from "@repo/features/task-wire";
import { Data, Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { taskActivityReported } from "../accounts/onboarding-events.js";
import { linkCause, type WorkCause } from "../agents/coder-host/from-message.js";
import { viaClientOf } from "../auth/caller-connection.js";
import {
  recordServerEvent,
  SERVER_EVENT,
  type SERVER_TASK_SOURCE,
} from "../events/server-events.js";
import type { GitHubApp } from "../github/github-app.js";
import { workspaceRepository } from "../github/workspace-repository.js";
import type { HostedRefusal } from "../http/http-effect.js";
import { taskParentOf } from "./task-parent.js";

class TaskRelationUnreached extends Data.TaggedError("TaskRelationUnreached") {}

class TaskParentHeld extends Data.TaggedError("TaskParentHeld") {}

export type TaskCreateRelationRefused =
  | TaskRelationUnreached
  | TaskParentHeld
  | TaskParentUnreached
  | TaskParentRepositoryDiffers
  | TaskParentCycle
  | TaskBlockSelf
  | TaskBlockAcrossWorkspaces
  | TaskBlockCycle;

export type TaskCreateRelationAsked =
  | {
      readonly kind: typeof TASK_CREATE_RELATION_KIND.PARENT_OF;
      readonly taskId: string;
      readonly repository: string | null;
    }
  | { readonly kind: TaskBlockRelation; readonly taskId: string };

function blockPairOf(taskId: string, otherId: string, kind: TaskBlockRelation): TaskBlockPair {
  return kind === TASK_CREATE_RELATION_KIND.BLOCKED_BY
    ? { blockerTaskId: otherId, blockedTaskId: taskId }
    : { blockerTaskId: taskId, blockedTaskId: otherId };
}

const relationAsked = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
  relation: TaskCreateRelation,
  repositoryAsked: string | null | undefined,
): Effect.fn.Return<
  TaskCreateRelationAsked | undefined,
  TaskRelationUnreached | TaskParentRepositoryDiffers | StoreFailure,
  DatabaseServices
> {
  const { kind, taskId } = relation;

  if (kind === TASK_CREATE_RELATION_KIND.SUB_TASK_OF) return undefined;
  const header = yield* readTaskHeader(db, taskId);

  if (Option.isNone(header) || header.value.workspaceId !== workspaceId) {
    return yield* new TaskRelationUnreached();
  }

  if (kind !== TASK_CREATE_RELATION_KIND.PARENT_OF) return { kind, taskId };
  const { repository } = header.value;

  if (repositoryAsked !== undefined && !sameTreeRepository(repositoryAsked, repository)) {
    return yield* new TaskParentRepositoryDiffers({ repository });
  }

  return { kind, taskId, repository };
});

const relationsAsked = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string,
  relations: readonly TaskCreateRelation[],
  repositoryAsked: string | null | undefined,
): Effect.fn.Return<
  readonly TaskCreateRelationAsked[],
  TaskRelationUnreached | TaskParentRepositoryDiffers | StoreFailure,
  DatabaseServices
> {
  const confirmed: TaskCreateRelationAsked[] = [];
  let repository = repositoryAsked;

  for (const relation of relations) {
    const asked = yield* relationAsked(db, workspaceId, relation, repository);

    if (asked === undefined) continue;

    if (asked.kind === TASK_CREATE_RELATION_KIND.PARENT_OF) repository = asked.repository;
    confirmed.push(asked);
  }

  return confirmed;
});

const parentTaken = (
  db: MemberDatabase,
  taskId: string,
  otherId: string,
): Effect.Effect<
  Option.Option<void>,
  | StoreFailure
  | TaskParentHeld
  | TaskParentUnreached
  | TaskParentRepositoryDiffers
  | TaskParentCycle,
  DatabaseServices
> =>
  Effect.gen(function* () {
    const reached = yield* lockTasksForBlocks(db, [otherId]);

    if (reached !== 1) return Option.none();
    const header = yield* readTaskHeader(db, otherId);

    if (Option.isNone(header)) return Option.none();

    if (header.value.parentTaskId !== null) return yield* new TaskParentHeld();

    return Option.map(yield* setTaskParent(db, otherId, taskId), () => undefined);
  });

function relationWritten(
  db: MemberDatabase,
  taskId: string,
  asked: TaskCreateRelationAsked,
): Effect.Effect<void, StoreFailure | TaskCreateRelationRefused, DatabaseServices> {
  const written: Effect.Effect<
    Option.Option<void>,
    StoreFailure | TaskCreateRelationRefused,
    DatabaseServices
  > = asked.kind === TASK_CREATE_RELATION_KIND.PARENT_OF
    ? parentTaken(db, taskId, asked.taskId)
    : Effect.map(
        addTaskBlock(db, blockPairOf(taskId, asked.taskId, asked.kind)),
        Option.map(() => undefined),
      );

  return Effect.flatMap(written, (related) =>
    Option.isNone(related) ? Effect.fail(new TaskRelationUnreached()) : Effect.void,
  );
}

function taskStarted(
  db: MemberDatabase,
  started: NewTask & { readonly id?: string },
  holding: readonly string[],
): Effect.Effect<
  TaskStartCommitted,
  StoreFailure | TaskAssigneeNotMember | TaskManagerRefused | TaskIdTaken,
  DatabaseServices
> {
  const { id } = started;

  if (id !== undefined) return createTaskCommittedOnce(db, { ...started, id }, holding);

  return Effect.map(createTaskCommitted(db, started, holding), (created) => ({
    ...created,
    made: true,
  }));
}

function createTaskRelated(
  db: MemberDatabase,
  started: NewTask & { readonly id?: string },
  asked: readonly TaskCreateRelationAsked[],
): Effect.Effect<
  TaskStartCommitted,
  | StoreFailure
  | TaskAssigneeNotMember
  | TaskManagerRefused
  | TaskIdTaken
  | TaskCreateRelationRefused,
  DatabaseServices
> {
  if (asked.length === 0) return taskStarted(db, started, []);

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const touched = asked.map((relation) => relation.taskId);

        const created = yield* taskStarted(
          db,
          started,
          started.parentTaskId === undefined ? touched : [started.parentTaskId, ...touched],
        );

        if (!created.made) return created;
        const taskId = created.task.task.id;

        for (const relation of asked) yield* relationWritten(db, taskId, relation);
        const read = yield* readTask(db, taskId);

        if (Option.isNone(read))
          return yield* Effect.die(new Error("the task started did not read"));

        return created.txid === undefined
          ? { task: read.value, made: true }
          : { task: read.value, txid: created.txid, made: true };
      }),
    ),
  );
}

type RevisionWriter = Parameters<typeof recordRevision>[0]["writer"];

export type TaskCreateAsked = Omit<
  NewTask,
  "repository" | "githubAccess" | "assigneeId" | "managerAgentId"
> & {
  readonly id?: string;
  readonly repository?: string | null;
  readonly assigneeId?: string | null;
  readonly managerAgentId?: string | null;
  readonly relations: readonly TaskCreateRelation[];
  readonly writer?: RevisionWriter;
  readonly cause?: WorkCause;
};

export interface TaskCreated extends TaskStartCommitted {
  readonly repository: string | null;
  readonly githubAccess: GitHubAccess;
}

type ServerTaskSource = (typeof SERVER_TASK_SOURCE)[keyof typeof SERVER_TASK_SOURCE];

export function taskCreateReported(
  userId: string,
  workspaceId: string,
  source: ServerTaskSource,
): Effect.Effect<void, never, DatabaseServices> {
  return Effect.andThen(
    recordServerEvent(SERVER_EVENT.TASK_CREATE, { userId, workspaceId }, { source }),
    taskActivityReported(userId),
  );
}

export const createTaskAsked = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  asked: TaskCreateAsked,
  source: ServerTaskSource,
): Effect.fn.Return<
  TaskCreated,
  | StoreFailure
  | HostedRefusal
  | TaskAssigneeNotMember
  | TaskManagerRefused
  | TaskIdTaken
  | TaskCreateRelationRefused,
  GitHubApp | HttpClient.HttpClient | DatabaseServices
> {
  const {
    relations,
    writer,
    cause,
    organizationId,
    repository,
    assigneeId: assigneeAsked,
    managerAgentId: managerAsked,
    ...fields
  } = asked;

  const parentTaskId =
    asked.parentTaskId ??
    relations.find((relation) => relation.kind === TASK_CREATE_RELATION_KIND.SUB_TASK_OF)?.taskId;

  const parent =
    parentTaskId === undefined
      ? undefined
      : yield* taskParentOf(db, organizationId, parentTaskId, repository);

  const beside = yield* relationsAsked(
    db,
    organizationId,
    relations,
    parent === undefined ? repository : parent.repository,
  );

  const childOf = beside.find((each) => each.kind === TASK_CREATE_RELATION_KIND.PARENT_OF);

  const {
    repository: named,
    assigneeId,
    managerAgentId,
    inheritedManagerAgentId,
  } = taskStartDefaults(
    { repository, assigneeId: assigneeAsked, managerAgentId: managerAsked },
    {
      parent,
      child: childOf?.kind === TASK_CREATE_RELATION_KIND.PARENT_OF ? childOf : undefined,
    },
  );

  const reached =
    named === null
      ? { repository: null, githubAccess: GITHUB_ACCESS.APP }
      : yield* Effect.map(workspaceRepository(organizationId, named, db.userId), (each) => ({
          repository: each.repository.fullName,
          githubAccess: each.access,
        }));

  const started = {
    ...fields,
    organizationId,
    ...reached,
    ...(assigneeId === null ? undefined : { assigneeId }),
    ...(managerAgentId === null ? undefined : { managerAgentId }),
    ...(inheritedManagerAgentId === null ? undefined : { inheritedManagerAgentId }),
    ...(parent === undefined ? undefined : { parentTaskId: parent.id }),
  };

  const text = started.text ?? "";
  const write = createTaskRelated(db, started, beside);

  const revised = (taskId: string) =>
    text === "" || writer === undefined
      ? Effect.void
      : Effect.andThen(
          Effect.flatMap(viaClientOf(db.userId), (viaClientId) =>
            recordRevision({
              taskId,
              writer,
              userId: db.userId,
              before: "",
              after: text,
              changes: 1,
              savedBefore: Option.none(),
              viaClientId,
            }),
          ),
          forgetDescriptionEdits(taskId),
        );

  const linked = (taskId: string) =>
    cause === undefined ? Effect.void : linkCause({ kind: ORIGIN_SUBJECT.TASK, taskId }, cause);

  const created =
    (text === "" || writer === undefined) && cause === undefined
      ? yield* write
      : yield* Effect.flatMap(SqlClient.SqlClient, (client) =>
          client.withTransaction(
            Effect.tap(write, (made) =>
              made.made
                ? Effect.andThen(revised(made.task.task.id), linked(made.task.task.id))
                : Effect.void,
            ),
          ),
        );

  if (created.made) yield* taskCreateReported(db.userId, organizationId, source);

  return { ...created, ...reached };
});
