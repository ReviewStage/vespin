import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { TASK_SETTLED, type TaskSummary } from "@repo/features/task-wire";
import {
  and,
  eq,
  gte,
  type IR,
  inArray,
  isNull,
  isUndefined,
  not,
  or,
  type Ref,
} from "@tanstack/db";
import type { AgentRow, PlanRow } from "./task-list-rows.js";

export const TASK_WINDOW = {
  OPEN: "open",
  UNSETTLED: "unsettled",
  CHILDREN: "children",
  IDS: "ids",
  NUMBERS: "numbers",
  PAGE: "page",
  PERSON: "person",
  ABOUT_AGENT: "about-agent",
  RECENT: "recent",
  LIVE: "live",
  WORKSPACE: "workspace",
} as const;

export type TaskWindow =
  | { readonly kind: typeof TASK_WINDOW.OPEN; readonly workspaceId: string | undefined }
  | {
      readonly kind: typeof TASK_WINDOW.UNSETTLED;
      readonly workspaceId: string;
      readonly ids: readonly string[];
    }
  | { readonly kind: typeof TASK_WINDOW.CHILDREN; readonly parentIds: readonly string[] }
  | { readonly kind: typeof TASK_WINDOW.IDS; readonly ids: readonly string[] }
  | { readonly kind: typeof TASK_WINDOW.NUMBERS; readonly numbers: readonly number[] }
  | {
      readonly kind: typeof TASK_WINDOW.PAGE;
      readonly taskId: string;
      readonly related: readonly string[];
    }
  | {
      readonly kind: typeof TASK_WINDOW.PERSON;
      readonly workspaceId: string | undefined;
      readonly userId: string;
    }
  | {
      readonly kind: typeof TASK_WINDOW.ABOUT_AGENT;
      readonly workspaceId: string | undefined;
      readonly agentId: string;
    }
  | { readonly kind: typeof TASK_WINDOW.RECENT; readonly since: number }
  | {
      readonly kind: typeof TASK_WINDOW.LIVE;
      readonly workspaceId: string | undefined;
      readonly since: number;
    }
  | { readonly kind: typeof TASK_WINDOW.WORKSPACE; readonly workspaceId: string | undefined };

export const AGENT_WINDOW = {
  ON_TASKS: "on-tasks",
  IDS: "ids",
  STARTED_BY_AGENT: "started-by-agent",
  STARTED_BY_MEMBER: "started-by-member",
  WORKSPACE: "workspace",
  MANAGERS: "managers",
} as const;

export type AgentWindow =
  | {
      readonly kind: typeof AGENT_WINDOW.ON_TASKS;
      readonly taskIds: readonly string[];
      readonly archived: boolean;
    }
  | { readonly kind: typeof AGENT_WINDOW.IDS; readonly ids: readonly string[] }
  | { readonly kind: typeof AGENT_WINDOW.STARTED_BY_AGENT; readonly agentId: string }
  | {
      readonly kind: typeof AGENT_WINDOW.STARTED_BY_MEMBER;
      readonly workspaceId: string | undefined;
      readonly userId: string;
    }
  | {
      readonly kind: typeof AGENT_WINDOW.WORKSPACE;
      readonly workspaceId: string | undefined;
      readonly archived: boolean;
    }
  | { readonly kind: typeof AGENT_WINDOW.MANAGERS; readonly workspaceId: string };

const EVERY_ROW: IR.BasicExpression<boolean> = eq(true, true);

function inWorkspace(
  workspaceId: string | undefined,
  of: (workspaceId: string) => IR.BasicExpression<boolean>,
): IR.BasicExpression<boolean> {
  return workspaceId === undefined ? EVERY_ROW : of(workspaceId);
}

function taskOpen(task: Ref<TaskSummary>): IR.BasicExpression<boolean> {
  return or(isUndefined(task.status), not(inArray(task.status, [...TASK_SETTLED])));
}

export function taskWindowWhere(
  task: Ref<TaskSummary>,
  window: TaskWindow,
): IR.BasicExpression<boolean> {
  switch (window.kind) {
    case TASK_WINDOW.OPEN:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id)),
        or(taskOpen(task), not(isUndefined(task.pinnedAt))),
      );
    case TASK_WINDOW.UNSETTLED:
      return and(
        eq(task.workspaceId, window.workspaceId),
        window.ids.length === 0
          ? taskOpen(task)
          : or(inArray(task.id, [...window.ids]), taskOpen(task)),
      );
    case TASK_WINDOW.CHILDREN:
      return inArray(task.parentTaskId, [...window.parentIds]);
    case TASK_WINDOW.IDS:
      return inArray(task.id, [...window.ids]);
    case TASK_WINDOW.NUMBERS:
      return inArray(task.number, [...window.numbers]);
    case TASK_WINDOW.PAGE:
      return or(
        eq(task.id, window.taskId),
        eq(task.parentTaskId, window.taskId),
        inArray(task.id, [...window.related]),
      );
    case TASK_WINDOW.PERSON:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id)),
        or(
          eq(task.assignee?.userId, window.userId),
          eq(task.createdBy?.userId, window.userId),
          eq(task.ownerId, window.userId),
        ),
      );
    case TASK_WINDOW.ABOUT_AGENT:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id)),
        or(eq(task.origin?.agentId, window.agentId), eq(task.manager?.agentId, window.agentId)),
      );
    case TASK_WINDOW.RECENT:
      return or(gte(task.createdAt, window.since), taskOpen(task));
    case TASK_WINDOW.LIVE:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id)),
        or(taskOpen(task), not(isUndefined(task.pinnedAt)), gte(task.updatedAt, window.since)),
      );
    case TASK_WINDOW.WORKSPACE:
      return inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id));
  }
}

export function agentWindowWhere(
  agent: Ref<ListedAgent>,
  window: AgentWindow,
): IR.BasicExpression<boolean> {
  const unarchived = isUndefined(agent.archivedAt);

  switch (window.kind) {
    case AGENT_WINDOW.ON_TASKS:
      return window.archived
        ? inArray(agent.taskId, [...window.taskIds])
        : and(inArray(agent.taskId, [...window.taskIds]), unarchived);
    case AGENT_WINDOW.IDS:
      return inArray(agent.id, [...window.ids]);
    case AGENT_WINDOW.STARTED_BY_AGENT:
      return and(eq(agent.startedByAgentId, window.agentId), unarchived);
    case AGENT_WINDOW.STARTED_BY_MEMBER:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(agent.workspaceId, id)),
        eq(agent.startedBy?.userId, window.userId),
        unarchived,
      );
    case AGENT_WINDOW.WORKSPACE:
      return window.archived
        ? inWorkspace(window.workspaceId, (id) => eq(agent.workspaceId, id))
        : and(
            inWorkspace(window.workspaceId, (id) => eq(agent.workspaceId, id)),
            unarchived,
          );
    case AGENT_WINDOW.MANAGERS:
      return and(
        eq(agent.kind, AGENT_KIND.MANAGER),
        isNull(agent.taskId),
        eq(agent.workspaceId, window.workspaceId),
        unarchived,
      );
  }
}

function planOpen(plan: Ref<PlanRow>): IR.BasicExpression<boolean> {
  return not(inArray(plan.status, [...TASK_SETTLED]));
}

export function planWindowWhere(
  plan: Ref<PlanRow>,
  window: TaskWindow,
): IR.BasicExpression<boolean> {
  const workspace = (workspaceId: string | undefined) =>
    inWorkspace(workspaceId, (id) => eq(plan.workspaceId, id));

  switch (window.kind) {
    case TASK_WINDOW.OPEN:
      return and(workspace(window.workspaceId), or(planOpen(plan), not(isNull(plan.pinnedAt))));
    case TASK_WINDOW.UNSETTLED:
      return and(
        eq(plan.workspaceId, window.workspaceId),
        window.ids.length === 0
          ? planOpen(plan)
          : or(inArray(plan.id, [...window.ids]), planOpen(plan)),
      );
    case TASK_WINDOW.CHILDREN:
      return inArray(plan.parentTaskId, [...window.parentIds]);
    case TASK_WINDOW.IDS:
      return inArray(plan.id, [...window.ids]);
    case TASK_WINDOW.NUMBERS:
      return inArray(plan.number, [...window.numbers]);
    case TASK_WINDOW.PAGE:
      return or(
        eq(plan.id, window.taskId),
        eq(plan.parentTaskId, window.taskId),
        inArray(plan.id, [...window.related]),
      );
    case TASK_WINDOW.PERSON:
      return and(
        workspace(window.workspaceId),
        or(eq(plan.assigneeId, window.userId), eq(plan.ownerId, window.userId)),
      );
    case TASK_WINDOW.ABOUT_AGENT:
      return and(
        workspace(window.workspaceId),
        or(eq(plan.creatorAgentId, window.agentId), eq(plan.managerAgentId, window.agentId)),
      );
    case TASK_WINDOW.RECENT:
      return or(gte(plan.createdAt, window.since), planOpen(plan));
    case TASK_WINDOW.LIVE:
      return and(
        workspace(window.workspaceId),
        or(planOpen(plan), not(isNull(plan.pinnedAt)), gte(plan.updatedAt, window.since)),
      );
    case TASK_WINDOW.WORKSPACE:
      return workspace(window.workspaceId);
  }
}

export function agentRowWindowWhere(
  agent: Ref<AgentRow>,
  window: AgentWindow,
): IR.BasicExpression<boolean> {
  const unarchived = isNull(agent.archivedAt);

  const workspace = (workspaceId: string | undefined) =>
    inWorkspace(workspaceId, (id) => eq(agent.workspaceId, id));

  switch (window.kind) {
    case AGENT_WINDOW.ON_TASKS:
      return window.archived
        ? inArray(agent.taskId, [...window.taskIds])
        : and(inArray(agent.taskId, [...window.taskIds]), unarchived);
    case AGENT_WINDOW.IDS:
      return inArray(agent.id, [...window.ids]);
    case AGENT_WINDOW.STARTED_BY_AGENT:
      return and(eq(agent.startedByAgentId, window.agentId), unarchived);
    case AGENT_WINDOW.STARTED_BY_MEMBER:
      return and(workspace(window.workspaceId), eq(agent.starterId, window.userId), unarchived);
    case AGENT_WINDOW.WORKSPACE:
      return window.archived
        ? workspace(window.workspaceId)
        : and(workspace(window.workspaceId), unarchived);
    case AGENT_WINDOW.MANAGERS:
      return and(
        eq(agent.kind, AGENT_KIND.MANAGER),
        isNull(agent.taskId),
        eq(agent.workspaceId, window.workspaceId),
        unarchived,
      );
  }
}

export function continuingWhere(
  agent: Ref<AgentRow>,
  agentIds: readonly string[],
): IR.BasicExpression<boolean> {
  return inArray(agent.startedFrom?.agentId, [...agentIds]);
}
