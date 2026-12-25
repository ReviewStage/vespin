import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { listAgents } from "@repo/database/models/agent-store";
import { QUIET_TASK_SUBJECT, quietTaskChecksTried } from "@repo/database/models/task-stalls";
import {
  checkTreeRepository,
  managerAdmitted,
  readTaskHeader,
  type TaskChanged,
  type TaskChanges,
  updateTaskCommitted,
} from "@repo/database/models/task-store";
import { isWorkspaceMember, reachesWorkspace } from "@repo/database/models/workspace-store";
import { storeWriter } from "@repo/database/models/writer";
import type { StoredArchive } from "@repo/database/schemas/agent";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { isTaskSettled, TASK_STATUS, type TaskUpdateRequest } from "@repo/features/task-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { Data, Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import { archivedWithTaskLetGo, doneTaskArchive } from "../agents/agent-change.js";
import { chiefOfStaffRoundsTaskMoved } from "../agents/chief-of-staff-round-clock.js";
import { everyStoppedForGood, everyStopsForGood } from "../agents/coder-host/stop.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import type { SandboxDeleteReach } from "../agents/session-sandboxes.js";
import { recordServerEvent, SERVER_EVENT, SERVER_TASK_FINISHER } from "../events/server-events.js";
import type { GitHubApp } from "../github/github-app.js";
import { workspaceRepository } from "../github/workspace-repository.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import {
  refreshTaskAgentsLiveActivitiesAfterResponse,
  refreshTaskThreadsAfterResponse,
} from "../push/live-activities.js";
import { archiveAskedStatus } from "./archive-settle.js";

const STOPPER = storeWriter({ tools: CODER_TOOL_SET });

function threadsMoved({ task, statusMoved, workspaceMoved, reassigned }: TaskChanged): boolean {
  return reassigned !== undefined || workspaceMoved || (statusMoved && isTaskSettled(task.status));
}

export type TaskChangeRequest = Omit<TaskUpdateRequest, "runsOn"> & {
  readonly assignsMover?: boolean;
};

class MoveRefused extends Data.TaggedError("MoveRefused")<{ readonly refusal: HostedRefusal }> {}

const movedRepositoryReached =
  (workspaceId: string, member: string) =>
  (
    repository: string | null,
  ): Effect.Effect<void, MoveRefused, GitHubApp | HttpClient.HttpClient | DatabaseServices> =>
    repository === null
      ? Effect.void
      : workspaceRepository(workspaceId, repository, member).pipe(
          Effect.asVoid,
          Effect.mapError((refusal) => new MoveRefused({ refusal })),
        );

export interface TaskChangeConfirmed {
  readonly changes: TaskChanges;
  readonly moveGuard: ReturnType<typeof movedRepositoryReached> | undefined;
  readonly stopped: ReadonlySet<string>;
}

const everyAgentStopped = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  taskId: string,
) {
  const agents = yield* hostedStoreOrUnavailable(listAgents(userId, taskId));

  if (!(yield* everyStopsForGood(agents))) {
    return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
  }

  yield* everyStoppedForGood(STOPPER, userId, agents);

  return new Set(agents.map((agent) => agent.id));
});

export const taskChangeAsked = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  taskId: string,
  asked: TaskChangeRequest,
): Effect.fn.Return<
  TaskChangeConfirmed,
  HostedRefusal,
  GitHubApp | HttpClient.HttpClient | DatabaseServices | SandboxRegistry
> {
  const header = yield* hostedStoreOrUnavailable(readTaskHeader(db, taskId));

  if (Option.isNone(header)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { ownerId, status: standing } = header.value;
  const organizationId = asked.workspaceId;

  if (organizationId !== undefined) {
    if (ownerId !== db.userId) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
    const reached = yield* hostedStoreOrUnavailable(reachesWorkspace(db, organizationId));

    if (!reached) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const workspaceId = organizationId ?? header.value.workspaceId;

  const reached =
    asked.repository === undefined
      ? undefined
      : asked.repository === null
        ? { repository: null, githubAccess: GITHUB_ACCESS.APP }
        : yield* Effect.map(
            workspaceRepository(
              workspaceId,
              asked.repository,
              ownerId === db.userId ? db.userId : undefined,
            ),
            (each) => ({ repository: each.repository.fullName, githubAccess: each.access }),
          );

  const { assigneeId } = asked;

  if (assigneeId !== undefined && assigneeId !== null && assigneeId !== header.value.assigneeId) {
    const member = yield* hostedStoreOrUnavailable(isWorkspaceMember(assigneeId, workspaceId));

    if (!member) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const { managerAgentId } = asked;

  if (
    managerAgentId !== undefined &&
    (managerAgentId !== header.value.managerAgentId || workspaceId !== header.value.workspaceId)
  ) {
    yield* managerAdmitted(db, managerAgentId, workspaceId).pipe(
      Effect.catchTag(
        "TaskManagerRefused",
        () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST),
        (failure) => hostedStoreOrUnavailable(Effect.fail(failure)),
      ),
    );
  }

  if (reached !== undefined) {
    yield* checkTreeRepository(db, taskId, reached.repository).pipe(
      Effect.catchTag(
        "TaskTreeRepositoryLocked",
        () => Effect.fail(HOSTED_REFUSAL.CHILD_REPOSITORY_LOCKED),
        (failure) => hostedStoreOrUnavailable(Effect.fail(failure)),
      ),
    );
  }

  if (asked.archived === true) yield* everyAgentStopped(db.userId, taskId);

  const stopped: ReadonlySet<string> =
    isTaskSettled(asked.status) && asked.status !== standing && asked.stopAgents === true
      ? yield* everyAgentStopped(db.userId, taskId)
      : new Set();

  const status =
    asked.status !== undefined || asked.archived === undefined
      ? asked.status
      : yield* hostedStoreOrUnavailable(
          archiveAskedStatus(db.userId, taskId, standing, asked.archived),
        );

  return {
    changes: {
      ...(asked.name === undefined ? undefined : { name: asked.name }),
      ...(organizationId === undefined ? undefined : { organizationId }),
      ...reached,
      ...(asked.pinned === undefined ? undefined : { pinned: asked.pinned }),
      ...(asked.pinPosition === undefined ? undefined : { pinPosition: asked.pinPosition }),
      ...(asked.readMark === undefined ? undefined : { readMark: asked.readMark }),
      ...(status === undefined ? undefined : { status }),
      ...(asked.priority === undefined ? undefined : { priority: asked.priority }),
      ...(assigneeId === undefined ? undefined : { assigneeId }),
      ...(managerAgentId === undefined ? undefined : { managerAgentId }),
      ...(asked.assignsMover === undefined ? undefined : { assignsMover: asked.assignsMover }),
    },
    moveGuard:
      organizationId === undefined ? undefined : movedRepositoryReached(organizationId, db.userId),
    stopped,
  };
});

export const taskChangeWritten = (
  db: MemberDatabase,
  taskId: string,
  { changes, moveGuard, stopped }: TaskChangeConfirmed,
  archivedBy: StoredArchive,
) =>
  updateTaskCommitted(db, taskId, changes, moveGuard, doneTaskArchive(archivedBy, stopped)).pipe(
    Effect.catchTags(
      {
        MoveRefused: (refused) => Effect.fail(refused.refusal),
        TaskAssigneeNotMember: () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST),
        TaskManagerRefused: () => Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST),
        TaskTreeRepositoryLocked: () => Effect.fail(HOSTED_REFUSAL.CHILD_REPOSITORY_LOCKED),
      },
      (failure) => hostedStoreOrUnavailable(Effect.fail(failure)),
    ),
  );

export const taskChangeSettled = /* @__PURE__ */ Effect.fnUntraced(function* (
  reach: SandboxDeleteReach,
  userId: string,
  changed: TaskChanged,
) {
  const { task, archived, statusMoved, managerMoved, workspaceMoved, reassigned } = changed;
  yield* archivedWithTaskLetGo(reach, archived);

  if (threadsMoved(changed)) {
    yield* refreshTaskThreadsAfterResponse(task.id, [reassigned?.from ?? null]);
  }

  if (managerMoved || workspaceMoved) yield* refreshTaskAgentsLiveActivitiesAfterResponse(task.id);

  if (statusMoved && task.status === TASK_STATUS.IN_PROGRESS) {
    yield* quietTaskChecksTried(QUIET_TASK_SUBJECT.TASK, task.id);
  }

  if (statusMoved) {
    yield* Effect.forEach(
      new Set([userId, task.assignee?.userId ?? userId]),
      chiefOfStaffRoundsTaskMoved,
      { discard: true },
    );
  }

  if (statusMoved && isTaskSettled(task.status)) {
    yield* recordServerEvent(
      SERVER_EVENT.TASK_FINISH,
      { userId, workspaceId: task.workspaceId },
      { status: task.status, by: SERVER_TASK_FINISHER.MEMBER },
    );
  }
});
