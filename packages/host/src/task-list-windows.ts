import { AGENT_KIND, type ListedAgent } from "@repo/features/agent-wire";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import { type ListedPullRequest, TASK_SETTLED, type TaskSummary } from "@repo/features/task-wire";
import { and, eq, gte, type IR, inArray, isUndefined, not, or, type Ref } from "@tanstack/db";

export const TASK_WINDOW = {
  OPEN: "open",
  IDS: "ids",
  NUMBERS: "numbers",
  PERSON: "person",
  ABOUT_AGENT: "about-agent",
  RECENT: "recent",
  WORKSPACE: "workspace",
} as const;

export type TaskWindow =
  | { readonly kind: typeof TASK_WINDOW.OPEN; readonly workspaceId: string | undefined }
  | { readonly kind: typeof TASK_WINDOW.IDS; readonly ids: readonly string[] }
  | { readonly kind: typeof TASK_WINDOW.NUMBERS; readonly numbers: readonly number[] }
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
  | { readonly kind: typeof TASK_WINDOW.WORKSPACE; readonly workspaceId: string | undefined };

export const AGENT_WINDOW = {
  IDS: "ids",
  WORKING_FOR_MEMBER: "working-for-member",
  WORKSPACE: "workspace",
} as const;

export type AgentWindow =
  | { readonly kind: typeof AGENT_WINDOW.IDS; readonly ids: readonly string[] }
  | {
      readonly kind: typeof AGENT_WINDOW.WORKING_FOR_MEMBER;
      readonly workspaceId: string | undefined;
      readonly userId: string;
    }
  | {
      readonly kind: typeof AGENT_WINDOW.WORKSPACE;
      readonly workspaceId: string | undefined;
      readonly archived: boolean;
    };

const EVERY_ROW: IR.BasicExpression<boolean> = eq(true, true);

export function parentOfTask(task: TaskSummary): string | undefined {
  return task.parentTaskId;
}

export function workspaceOfTask(task: TaskSummary): string {
  return task.workspaceId;
}

export function byCodeUnit(one: string, other: string): number {
  if (one === other) return 0;

  return one < other ? -1 : 1;
}

export function newestTaskFirst(one: TaskSummary, other: TaskSummary): number {
  return other.createdAt - one.createdAt || byCodeUnit(other.id, one.id);
}

export function taskOfAgent(agent: ListedAgent): string | null {
  return agent.taskId;
}

export function taskOfPullRequest(listed: ListedPullRequest): string {
  return listed.taskId;
}

export function managerAskedForTask(task: TaskSummary): string | undefined {
  return task.fromMessage?.agentId;
}

export function managerAskedForAgent(agent: ListedAgent): string | undefined {
  return agent.fromMessage?.agentId;
}

export function starterOfAgent(agent: ListedAgent): string | undefined {
  return agent.archivedAt === undefined ? agent.startedByAgentId : undefined;
}

export function workspaceOfAgent(agent: ListedAgent): string | undefined {
  return agent.archivedAt === undefined ? agent.workspaceId : undefined;
}

export function workspaceOfManager(agent: ListedAgent): string | undefined {
  return agent.kind === AGENT_KIND.MANAGER && agent.taskId === null
    ? workspaceOfAgent(agent)
    : undefined;
}

export function pullRequestPlace(repository: string, number: number): string {
  return `${repository.toLowerCase()}#${number}`;
}

export function placeOfPullRequest(listed: ListedPullRequest): string | undefined {
  const address = pullRequestAddressOf(listed.pullRequest.url);

  return address === undefined ? undefined : pullRequestPlace(address.repository, address.number);
}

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
    case TASK_WINDOW.IDS:
      return inArray(task.id, [...window.ids]);
    case TASK_WINDOW.NUMBERS:
      return inArray(task.number, [...window.numbers]);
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
      return or(gte(task.updatedAt, window.since), taskOpen(task));
    case TASK_WINDOW.WORKSPACE:
      return inWorkspace(window.workspaceId, (id) => eq(task.workspaceId, id));
  }
}

export function agentWorksForWhere(
  agent: Ref<ListedAgent>,
  userId: string,
): IR.BasicExpression<boolean> {
  return or(
    inArray(userId, agent.worksFor),
    and(isUndefined(agent.worksFor), eq(agent.startedBy?.userId, userId)),
  );
}

export function agentWindowWhere(
  agent: Ref<ListedAgent>,
  window: AgentWindow,
): IR.BasicExpression<boolean> {
  const unarchived = isUndefined(agent.archivedAt);

  switch (window.kind) {
    case AGENT_WINDOW.IDS:
      return inArray(agent.id, [...window.ids]);
    case AGENT_WINDOW.WORKING_FOR_MEMBER:
      return and(
        inWorkspace(window.workspaceId, (id) => eq(agent.workspaceId, id)),
        agentWorksForWhere(agent, window.userId),
        unarchived,
      );
    case AGENT_WINDOW.WORKSPACE:
      return window.archived
        ? inWorkspace(window.workspaceId, (id) => eq(agent.workspaceId, id))
        : and(
            inWorkspace(window.workspaceId, (id) => eq(agent.workspaceId, id)),
            unarchived,
          );
  }
}
