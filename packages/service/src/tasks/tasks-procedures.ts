import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type Agent,
  agentTaskId,
  readAgentByKey,
  readVisibleAgent,
} from "@repo/database/models/agent-store";
import { listRevisions, readRevision } from "@repo/database/models/description-revisions";
import { devicesNamed } from "@repo/database/models/device-store";
import { keepRunsOnPick } from "@repo/database/models/runs-on-pick";
import {
  addTaskBlock,
  removeTaskBlock,
  type TaskBlockAcrossWorkspaces,
  type TaskBlockCycle,
  type TaskBlockEffect,
  type TaskBlockPair,
  type TaskBlockSelf,
  type TaskBlockWritten,
} from "@repo/database/models/task-block-store";
import { taskIdOfNumber } from "@repo/database/models/task-number-store";
import {
  listTasks,
  readTask,
  readTaskDescription,
  type StoredTask,
  setTaskParent,
  type TaskAssigneeNotMember,
  type TaskIdTaken,
  type TaskManagerRefused,
} from "@repo/database/models/task-store";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { ensurePersonalWorkspace, isWorkspaceMember } from "@repo/database/models/workspace-store";
import { type StoreWriter, storeWriter } from "@repo/database/models/writer";
import {
  AGENT_ARCHIVER,
  AGENT_KIND,
  AGENT_MACHINE,
  LOCAL_AGENT_REFUSAL,
} from "@repo/features/agent-wire";
import { TASK_START_STATUS } from "@repo/features/contract";
import { DESCRIPTION_EDIT_REFUSAL } from "@repo/features/description-edit";
import {
  startRelationsOf,
  TASK_BLOCK_CHANGE,
  TASK_BLOCK_RELATION,
  type Task,
  type TaskAgentRefusal,
  type TaskAgentStart,
  type TaskBlockRequest,
  type TaskRunsOnRequest,
  type TaskStartAnswer,
} from "@repo/features/task-wire";
import { Effect, Match, Option, Predicate } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { type StartReach, startRequestedAgent } from "../agents/coder-host/start.js";
import { summaryOf } from "../agents/coder-host/stop.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import type { SandboxDeleteReach } from "../agents/session-sandboxes.js";
import type { TypedTurn } from "../agents/sessions/agent-sessions.js";
import { withTaskAgents } from "../agents/task-agents.js";
import { SERVER_TASK_SOURCE } from "../events/server-events.js";
import { refreshRepositoryReads } from "../github/repository-reads.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { logStoreFailure, logStoreFailureAmong } from "../http/store-failure.js";
import {
  accountMiddleware,
  hosted,
  savedReceiptMiddleware,
  writeReceiptMiddleware,
} from "../orpc/base.js";
import {
  DESCRIPTION_SAVE_REFUSAL,
  DESCRIPTION_SAVE_STATUS,
  restoreRevision,
  saveDeveloperEdit,
} from "./description-notes.js";
import { taskChangeAsked, taskChangeSettled, taskChangeWritten } from "./task-change.js";
import { createTaskAsked, type TaskCreateRelationRefused } from "./task-create-relation.js";
import { deleteTaskStoppingAgents } from "./task-delete.js";
import { moveTaskRelation, type TaskRelationRefused } from "./task-relation.js";

export interface TasksProcedureSeams extends SandboxDeleteReach {
  resolveUserId: UserIdResolver;
  workspaces: WorkspaceSeams;
}

const startingWorkspace = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: TasksProcedureSeams,
  userId: string,
  workspaceId: string | undefined,
): Effect.fn.Return<string, HostedRefusal, DatabaseServices> {
  if (workspaceId !== undefined) {
    const member = yield* hostedStoreOrUnavailable(isWorkspaceMember(userId, workspaceId));

    if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return workspaceId;
  }

  const first = yield* hostedStoreOrUnavailable(
    ensurePersonalWorkspace(userId, seams.workspaces).pipe(
      Effect.catchTag("UnknownError", () =>
        Effect.as(
          Effect.logWarning("First workspace not made: the plugin refused"),
          Option.none<string>(),
        ),
      ),
    ),
  );

  if (Option.isNone(first)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);

  return first.value;
});

const startedBefore = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  idempotencyKey: string,
  organizationId: string,
): Effect.fn.Return<Option.Option<TaskStartAnswer>, HostedRefusal, DatabaseServices> {
  const made = yield* hostedStoreOrUnavailable(readAgentByKey(userId, idempotencyKey));

  if (Option.isNone(made)) return Option.none();

  const task = yield* hostedStoreOrUnavailable(
    readTaskDescription(userId, agentTaskId(made.value)),
  );

  if (Option.isNone(task) || task.value.workspaceId !== organizationId) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return Option.some({ task: task.value, agent: yield* summaryOf(userId, made.value) });
});

const managerOfStart = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  managerAgentId: string | null | undefined,
  organizationId: string,
): Effect.fn.Return<Agent, HostedRefusal, DatabaseServices> {
  if (managerAgentId === undefined || managerAgentId === null) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const manager = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, managerAgentId));

  if (
    Option.isNone(manager) ||
    manager.value.kind !== AGENT_KIND.MANAGER ||
    manager.value.organizationId !== organizationId ||
    manager.value.archivedAt !== null
  ) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return manager.value;
});

const agentMadeOn = (userId: string, taskId: string, idempotencyKey: string) =>
  Effect.gen(function* () {
    const made = yield* readAgentByKey(userId, idempotencyKey);

    if (Option.isNone(made) || made.value.taskId !== taskId) return Option.none();

    return Option.some(yield* summaryOf(userId, made.value));
  }).pipe(
    Effect.tapError(logStoreFailureAmong),
    Effect.orElseSucceed(() => Option.none()),
  );

const taskAfterStart = (userId: string, task: Task) =>
  readTaskDescription(userId, task.id).pipe(
    Effect.map(Option.getOrElse(() => task)),
    Effect.catch((failure) => Effect.as(logStoreFailure(failure), task)),
  );

const startedAgentOn = (
  userId: string,
  stored: StoredTask,
  agent: TaskAgentStart,
  reached: StartReach | undefined,
  manager: Agent | undefined,
) => {
  const { task } = stored;

  return startRequestedAgent(
    routedSessions<TypedTurn>(userId),
    userId,
    { taskId: task.id },
    agent,
    undefined,
    reached,
    stored,
    undefined,
    manager,
  ).pipe(
    Effect.flatMap((started) =>
      Effect.map(
        taskAfterStart(userId, task),
        (plan): TaskStartAnswer => ({
          task: plan,
          agent: started.agent,
          ...(started.txid === undefined ? undefined : { txid: started.txid }),
        }),
      ),
    ),
    Effect.catch((refusal) =>
      Effect.gen(function* () {
        const made = yield* agentMadeOn(userId, task.id, agent.idempotencyKey);

        if (Option.isSome(made)) {
          const plan = yield* taskAfterStart(userId, task);

          return { task: plan, agent: made.value } satisfies TaskStartAnswer;
        }

        yield* Effect.logWarning(
          `the agent a task's start asked for was refused: ${refusal.error}`,
        ).pipe(
          Effect.annotateLogs({
            ...(refusal.provider === undefined ? undefined : { provider: refusal.provider }),
            ...(agent.model === undefined ? undefined : { model: agent.model }),
          }),
        );

        const agentRefusal = taskAgentRefusalOf(refusal);

        return { task: task, agentRefusal } satisfies TaskStartAnswer;
      }),
    ),
  );
};

export const taskAgentRefusalOf = (refusal: HostedRefusal): TaskAgentRefusal => ({
  error: refusal.error,
  ...(refusal.resetsAt === undefined ? undefined : { resetsAt: refusal.resetsAt }),
  ...(refusal.capped === true ? { capped: refusal.capped } : undefined),
  ...(refusal.provider === undefined ? undefined : { provider: refusal.provider }),
  ...(refusal.localAgentRefusal === undefined ||
  refusal.localAgentRefusal === LOCAL_AGENT_REFUSAL.NOT_OWNER
    ? undefined
    : { localAgentRefusal: refusal.localAgentRefusal }),
  ...(refusal.billingRefusal === undefined
    ? undefined
    : { billingRefusal: refusal.billingRefusal }),
  ...(refusal.billingManager === undefined
    ? undefined
    : { billingManager: refusal.billingManager }),
});

const RESTORE_REFUSAL: ReadonlyMap<string, HostedRefusal> = new Map<string, HostedRefusal>([
  [DESCRIPTION_SAVE_REFUSAL.NO_TASK, HOSTED_REFUSAL.NOT_FOUND],
  [DESCRIPTION_SAVE_REFUSAL.NO_REVISION, HOSTED_REFUSAL.NOT_FOUND],
  [DESCRIPTION_SAVE_REFUSAL.TOO_LONG, HOSTED_REFUSAL.REQUEST_TOO_LARGE],
]);

const EDIT_REFUSAL: ReadonlyMap<string, HostedRefusal> = new Map<string, HostedRefusal>([
  [DESCRIPTION_SAVE_REFUSAL.NO_TASK, HOSTED_REFUSAL.NOT_FOUND],
]);

const pickKept = (userId: string, asked: TaskRunsOnRequest) =>
  Effect.gen(function* () {
    if (asked.machine === AGENT_MACHINE.DEVICE) {
      const device = (yield* devicesNamed([asked.deviceId])).get(asked.deviceId);

      if (device?.userId !== userId) return;
    }

    yield* keepRunsOnPick(userId, asked);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`the last Runs on pick could not be kept: ${failure._tag}`),
    ),
  );

function relationRefused(
  failure: TaskRelationRefused | TaskCreateRelationRefused | StoreFailure,
): Effect.Effect<never, HostedRefusal> {
  return Match.value(failure).pipe(
    Match.tag("TaskBlockCycle", () => Effect.fail(HOSTED_REFUSAL.TASK_BLOCK_CYCLE)),
    Match.tag("TaskBlockSelf", "TaskBlockAcrossWorkspaces", () =>
      Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST),
    ),
    Match.tag("TaskParentCycle", () => Effect.fail(HOSTED_REFUSAL.TASK_PARENT_CYCLE)),
    Match.tag("TaskParentRepositoryDiffers", () =>
      Effect.fail(HOSTED_REFUSAL.CHILD_REPOSITORY_LOCKED),
    ),
    Match.tag("TaskParentHeld", () => Effect.fail(HOSTED_REFUSAL.TASK_PARENT_HELD)),
    Match.tag("TaskParentUnreached", "TaskRelationUnreached", () =>
      Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
    ),
    Match.orElse((store) => hostedStoreOrUnavailable(Effect.fail(store))),
  );
}

function createRefused(
  failure:
    | HostedRefusal
    | TaskAssigneeNotMember
    | TaskManagerRefused
    | TaskIdTaken
    | TaskCreateRelationRefused
    | StoreFailure,
): Effect.Effect<never, HostedRefusal> {
  if (!("_tag" in failure)) return Effect.fail(failure);

  if (
    Predicate.isTagged(failure, "TaskAssigneeNotMember") ||
    Predicate.isTagged(failure, "TaskManagerRefused")
  )
    return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (Predicate.isTagged(failure, "TaskIdTaken")) return Effect.fail(HOSTED_REFUSAL.ID_TAKEN);

  return relationRefused(failure);
}

const blockWritten = (
  userId: string,
  taskId: string,
  change: TaskBlockRequest,
): Effect.Effect<Option.Option<TaskBlockWritten>, HostedRefusal, DatabaseServices> => {
  const pair: TaskBlockPair =
    change.relation === TASK_BLOCK_RELATION.BLOCKED_BY
      ? { blockerTaskId: change.taskId, blockedTaskId: taskId }
      : { blockerTaskId: taskId, blockedTaskId: change.taskId };

  const written: TaskBlockEffect<
    Option.Option<TaskBlockWritten>,
    TaskBlockSelf | TaskBlockAcrossWorkspaces | TaskBlockCycle
  > = change.change === TASK_BLOCK_CHANGE.ADD
    ? addTaskBlock(userId, pair)
    : removeTaskBlock(userId, pair);

  return Effect.catch(written, relationRefused);
};

export function tasksProcedures(seams: TasksProcedureSeams) {
  const writer: Effect.Effect<StoreWriter> = storeWriter({ tools: CODER_TOOL_SET });
  const tasks = hosted.tasks.use(accountMiddleware(seams.resolveUserId));

  return {
    list: tasks.list.effect(function* ({ context }) {
      yield* refreshRepositoryReads(context.userId);

      const tasks = yield* hostedStoreOrUnavailable(
        Effect.flatMap(listTasks(context.userId), (listed) =>
          withTaskAgents(context.userId, listed),
        ),
      );

      return { tasks: tasks };
    }),

    create: tasks.create.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const { userId } = context;
      const { agent } = input;
      const organizationId = yield* startingWorkspace(seams, userId, input.workspaceId);

      const before =
        agent === undefined
          ? Option.none()
          : yield* startedBefore(userId, agent.idempotencyKey, organizationId);

      if (Option.isSome(before)) return { status: TASK_START_STATUS.RETRIED, body: before.value };

      const manager =
        input.asManager === true
          ? yield* managerOfStart(userId, input.managerAgentId, organizationId)
          : undefined;

      const planning = agent === undefined ? input.planning : false;

      const {
        task: stored,
        txid,
        made: _made,
        ...reached
      } = yield* createTaskAsked(
        userId,
        {
          ...(input.id === undefined ? undefined : { id: input.id }),
          organizationId,
          ...(input.name === undefined ? undefined : { name: input.name }),
          ...(input.repository === undefined ? undefined : { repository: input.repository }),
          ...(planning === undefined ? undefined : { planning }),
          ...(input.brief === undefined ? undefined : { brief: input.brief }),
          ...(input.status === undefined ? undefined : { status: input.status }),
          ...(input.priority === undefined ? undefined : { priority: input.priority }),
          ...(input.assigneeId === undefined ? undefined : { assigneeId: input.assigneeId }),
          ...(input.managerAgentId === undefined
            ? undefined
            : { managerAgentId: input.managerAgentId }),
          ...(input.parentTaskId === undefined ? undefined : { parentTaskId: input.parentTaskId }),
          relations: startRelationsOf(input),
        },
        SERVER_TASK_SOURCE.SIDEBAR,
      ).pipe(Effect.catch(createRefused));

      if (input.runsOn !== undefined && agent === undefined) yield* pickKept(userId, input.runsOn);
      const runsOnOfAgent = agent?.runsOn ?? input.runsOn;

      const answer: TaskStartAnswer =
        agent === undefined
          ? { task: stored.task }
          : yield* startedAgentOn(
              userId,
              stored,
              runsOnOfAgent === undefined ? agent : { ...agent, runsOn: runsOnOfAgent },
              reached.repository === null
                ? undefined
                : { repository: reached.repository, access: reached.githubAccess },
              manager,
            );

      const committed = answer.txid ?? txid;

      return {
        status: TASK_START_STATUS.CREATED,
        body: committed === undefined ? answer : { ...answer, txid: committed },
      };
    }),

    find: tasks.find.effect(function* ({ input, context }) {
      const found = yield* hostedStoreOrUnavailable(
        taskIdOfNumber(context.userId, input.workspace, input.number),
      );

      if (Option.isNone(found)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { taskId: found.value };
    }),

    open: tasks.open.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.id);
      const opened = yield* hostedStoreOrUnavailable(readTask(context.userId, taskId));

      if (Option.isNone(opened)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const { task, brief } = opened.value;

      return { task, ...(brief === undefined ? undefined : { brief }) };
    }),

    update: tasks.update.use(writeReceiptMiddleware).effect(function* ({ input, context }) {
      const { userId } = context;
      const taskId = yield* pathUuid(input.params.id);
      const { runsOn: _runsOn, ...asked } = input.body;
      const confirmed = yield* taskChangeAsked(userId, taskId, asked);

      const task = yield* taskChangeWritten(userId, taskId, confirmed, {
        by: AGENT_ARCHIVER.MEMBER,
        userId,
      });

      if (Option.isNone(task)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      yield* taskChangeSettled(seams, userId, task.value);
      const { task: changed, txid } = task.value;

      return txid === undefined ? { task: changed } : { task: changed, txid };
    }),

    block: tasks.block.effect(function* ({ input, context }) {
      const { userId } = context;
      const taskId = yield* pathUuid(input.params.id);
      const written = yield* blockWritten(userId, taskId, input.body);

      if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const opened = yield* hostedStoreOrUnavailable(readTaskDescription(userId, taskId));

      if (Option.isNone(opened)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const { txid } = written.value;

      return txid === undefined ? { task: opened.value } : { task: opened.value, txid };
    }),

    parent: tasks.parent.effect(function* ({ input, context }) {
      const { userId } = context;
      const taskId = yield* pathUuid(input.params.id);

      const written = yield* Effect.catch(
        setTaskParent(userId, taskId, input.body.parentTaskId),
        relationRefused,
      );

      if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const { task: changed, txid } = written.value;

      return txid === undefined ? { task: changed } : { task: changed, txid };
    }),

    relation: tasks.relation.effect(function* ({ input, context }) {
      const { userId } = context;
      const taskId = yield* pathUuid(input.params.id);

      const written = yield* Effect.catch(
        moveTaskRelation(userId, taskId, input.body),
        relationRefused,
      );

      if (Option.isNone(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const opened = yield* hostedStoreOrUnavailable(readTaskDescription(userId, taskId));

      if (Option.isNone(opened)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
      const { txid } = written.value;

      return txid === undefined ? { task: opened.value } : { task: opened.value, txid };
    }),

    delete: tasks.delete.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.id);
      const { txid } = yield* deleteTaskStoppingAgents(writer, context.userId, taskId);

      return { deleted: true as const, txid };
    }),

    editDescription: tasks.editDescription.use(savedReceiptMiddleware).effect(function* ({
      input,
      context,
    }) {
      const taskId = yield* pathUuid(input.params.id);
      const saved = yield* saveDeveloperEdit({ userId: context.userId, taskId }, input.body);

      switch (saved.status) {
        case DESCRIPTION_SAVE_STATUS.SAVED:
          return {
            task: saved.task,
            ...(saved.txid === undefined ? undefined : { txid: saved.txid }),
          };
        case DESCRIPTION_SAVE_STATUS.CONFLICT:
          return {
            conflict:
              saved.by === undefined
                ? { current: saved.current }
                : { current: saved.current, by: saved.by },
          };
        case DESCRIPTION_SAVE_STATUS.NOT_SAVED:
          if (saved.reason === DESCRIPTION_SAVE_REFUSAL.TOO_LONG) {
            return { refused: DESCRIPTION_EDIT_REFUSAL.TOO_LONG };
          }

          return yield* Effect.fail(EDIT_REFUSAL.get(saved.reason) ?? HOSTED_REFUSAL.UNAVAILABLE);
      }
    }),

    descriptionRevisions: tasks.descriptionRevisions.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.id);

      return yield* hostedStoreOrUnavailable(listRevisions(context.userId, taskId, input.before));
    }),

    descriptionRevision: tasks.descriptionRevision.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.id);

      const revision = yield* hostedStoreOrUnavailable(
        readRevision(context.userId, taskId, input.seq),
      );

      if (Option.isNone(revision)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return { revision: revision.value };
    }),

    restoreDescription: tasks.restoreDescription.use(writeReceiptMiddleware).effect(function* ({
      input,
      context,
    }) {
      const taskId = yield* pathUuid(input.id);
      const restored = yield* restoreRevision({ userId: context.userId, taskId }, input.seq);

      if (restored.status !== DESCRIPTION_SAVE_STATUS.SAVED) {
        return yield* Effect.fail(
          RESTORE_REFUSAL.get(restored.reason) ?? HOSTED_REFUSAL.UNAVAILABLE,
        );
      }

      return {
        task: restored.task,
        ...(restored.txid === undefined ? undefined : { txid: restored.txid }),
      };
    }),
  };
}
