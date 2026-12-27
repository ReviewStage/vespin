import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import type {
  StoredTask,
  TaskAssigneeNotMember,
  TaskCommitted,
  TaskIdTaken,
  TaskManagerRefused,
} from "@repo/database/models/task-store";
import type { Viewer } from "@repo/wire";
import { Effect, type Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { AgentViewer } from "../agents/answer-reach.js";
import {
  type AgentAsk,
  type StartAsk,
  type StartedAgent,
  type StartServices,
  startAgent,
} from "../agents/coder-host/start.js";
import type { AgentSessions } from "../agents/sessions/agent-sessions.js";
import type { HostedRefusal } from "../http/http-effect.js";
import type { ModelChoiceRefused } from "../providers/model-catalog.js";
import {
  createTaskAsked,
  type ServerTaskSource,
  type TaskCreateAsked,
  type TaskCreateRelationRefused,
  taskCreateReported,
} from "../tasks/task-create-relation.js";

export type WorkViewer = typeof Viewer.cases.Member.Type | AgentViewer;

type WorkSessions = Effect.Effect<
  AgentSessions,
  HostedRefusal,
  HttpClient.HttpClient | DatabaseServices
>;

export interface TaskWork {
  readonly task: TaskCreateAsked;
  readonly source: ServerTaskSource;
}

export interface TaskAgentWork extends TaskWork {
  readonly agent: Effect.Effect<AgentAsk, HostedRefusal>;
  readonly sessions: WorkSessions;
}

export interface AgentWork {
  readonly agent: StartAsk;
  readonly sessions: WorkSessions;
}

type AgentRefused = HostedRefusal | ModelChoiceRefused;

type TaskRefused =
  | StoreFailure
  | HostedRefusal
  | TaskAssigneeNotMember
  | TaskManagerRefused
  | TaskIdTaken
  | TaskCreateRelationRefused;

type TaskMade = TaskCommitted<StoredTask>;

interface TaskAgentMade extends TaskMade {
  readonly agent: Result.Result<StartedAgent, AgentRefused>;
}

const taskMade = /* @__PURE__ */ Effect.fnUntraced(function* (
  viewer: WorkViewer,
  { task, source }: TaskWork,
): Effect.fn.Return<TaskMade, TaskRefused, DatabaseServices> {
  const { made, ...created } = yield* createTaskAsked(yield* memberDb(viewer.userId), task);

  if (made) yield* taskCreateReported(viewer.userId, task.organizationId, source);

  return created;
});

const taskAgentMade = /* @__PURE__ */ Effect.fnUntraced(function* (
  viewer: WorkViewer,
  work: TaskAgentWork,
): Effect.fn.Return<TaskAgentMade, TaskRefused, StartServices> {
  const created = yield* taskMade(viewer, work);
  const { task: landed } = created;

  const agent = yield* work.agent.pipe(
    Effect.flatMap((ask) =>
      startAgent(work.sessions, viewer.userId, { ...ask, taskId: landed.task.id, landed }),
    ),
    Effect.result,
  );

  return { ...created, agent };
});

export function startWork(
  viewer: WorkViewer,
  request: TaskAgentWork,
): Effect.Effect<TaskAgentMade, TaskRefused, StartServices>;
export function startWork(
  viewer: WorkViewer,
  request: TaskWork,
): Effect.Effect<TaskMade, TaskRefused, DatabaseServices>;
export function startWork(
  viewer: WorkViewer,
  request: AgentWork,
): Effect.Effect<StartedAgent, AgentRefused, StartServices>;
export function startWork(
  viewer: WorkViewer,
  request: TaskAgentWork | TaskWork | AgentWork,
): Effect.Effect<
  TaskAgentMade | TaskMade | StartedAgent,
  TaskRefused | AgentRefused,
  StartServices
> {
  if (!("task" in request)) return startAgent(request.sessions, viewer.userId, request.agent);

  return "agent" in request ? taskAgentMade(viewer, request) : taskMade(viewer, request);
}
