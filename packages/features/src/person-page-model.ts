import { agentAtWork } from "./agent-status.js";
import type { ListedAgent } from "./agent-wire.js";
import { automationOwner } from "./automation-list-model.js";
import { AUTOMATION_SCOPE, type AutomationSummary } from "./automation-wire.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { PERSON_PAGE_TASKS } from "./task-list-live.js";
import { createdByOnly, TASK_ORDER, taskTime } from "./task-list-model.js";
import type { TaskSummary } from "./task-wire.js";
import { workspaceManagersOf } from "./workspace-managers-model.js";

export const PERSON_TASKS_SHOWN = PERSON_PAGE_TASKS;

export interface PersonCounts {
  readonly assigned: number;
  readonly created: number;
  readonly agents: number;
}

export interface PersonCounted {
  readonly counts: PersonCounts;
  readonly held: PersonCounts;
}

export interface PersonAgent {
  readonly task: TaskSummary;
  readonly agent: ListedAgent;
  readonly at: number;
}

export interface PersonPage {
  readonly working: readonly PersonAgent[];
  readonly assigned: readonly TaskSummary[];
  readonly created: readonly TaskSummary[];
  readonly agents: readonly PersonAgent[];
  readonly managers: readonly ListedAgent[];
}

export function agentWorksForPerson(
  agent: Pick<ListedAgent, "worksFor" | "startedBy">,
  userId: string,
): boolean {
  return agent.worksFor === undefined
    ? agent.startedBy?.userId === userId
    : agent.worksFor.includes(userId);
}

function agentsOf(
  userId: string,
  tasks: readonly TaskSummary[],
  agents: readonly ListedAgent[],
): PersonAgent[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));

  return agents.flatMap((agent) => {
    const task = agent.taskId === null ? undefined : byId.get(agent.taskId);

    if (task === undefined || agent.archivedAt !== undefined) return [];

    if (!agentWorksForPerson(agent, userId)) return [];

    return [{ task, agent, at: agentLastMovedAt(agent) }];
  });
}

export function personPage(
  userId: string,
  tasks: readonly TaskSummary[],
  agents: readonly ListedAgent[] | undefined,
  workspace: { readonly id: string; readonly managers: readonly ListedAgent[] } | undefined,
): PersonPage {
  const theirs = agentsOf(userId, tasks, agents ?? []);
  const newest = (a: PersonAgent, b: PersonAgent) => b.at - a.at;

  const latest = (a: TaskSummary, b: TaskSummary) =>
    taskTime(b, TASK_ORDER.UPDATED) - taskTime(a, TASK_ORDER.UPDATED);

  const assignedToThem = (task: TaskSummary) => task.assignee?.userId === userId;

  return {
    working: theirs.filter(({ agent }) => agentAtWork(agent.status)).toSorted(newest),
    assigned: tasks.filter(assignedToThem).toSorted(latest),
    created: createdByOnly(tasks, userId)
      .filter((task) => !assignedToThem(task))
      .toSorted(latest),
    agents: theirs.filter(({ agent }) => !agentAtWork(agent.status)).toSorted(newest),
    managers:
      workspace === undefined
        ? []
        : workspaceManagersOf(workspace.managers, workspace.id).filter(
            (agent) => agent.startedBy?.userId === userId,
          ),
  };
}

export function personAutomations(
  automations: readonly AutomationSummary[],
  userId: string,
): readonly AutomationSummary[] {
  return automations.filter(
    (automation) =>
      automation.creatorId === userId && automationOwner(automation) === AUTOMATION_SCOPE.WORKSPACE,
  );
}

export function personRef(
  userId: string,
  tasks: readonly TaskSummary[],
  agents: readonly ListedAgent[] | undefined,
): { readonly userId: string; readonly name: string } | undefined {
  for (const task of tasks) {
    if (task.createdBy?.userId === userId) return task.createdBy;

    if (task.assignee?.userId === userId) return task.assignee;
  }

  const listed = new Set(tasks.map((task) => task.id));

  return agents?.find(
    (agent) =>
      agent.taskId !== null && listed.has(agent.taskId) && agent.startedBy?.userId === userId,
  )?.startedBy;
}

export function agentStarter(
  agents: readonly ListedAgent[] | undefined,
  agentId: string,
): string | undefined {
  return agents?.find((agent) => agent.id === agentId)?.startedBy?.userId;
}

export function personHeld(page: PersonPage): PersonCounts {
  return {
    assigned: page.assigned.length,
    created: page.created.length,
    agents: page.working.length + page.agents.length,
  };
}

export function personCounts(page: PersonPage, counted: PersonCounted | undefined): PersonCounts {
  const past = (key: keyof PersonCounts) =>
    counted === undefined ? 0 : Math.max(0, counted.counts[key] - counted.held[key]);

  return {
    assigned: page.assigned.length + past("assigned"),
    created: page.created.length + past("created"),
    agents: page.agents.length + past("agents"),
  };
}

export function personRows(page: PersonPage): number {
  return (
    page.working.length +
    Math.min(page.assigned.length, PERSON_TASKS_SHOWN) +
    Math.min(page.created.length, PERSON_TASKS_SHOWN) +
    page.agents.length +
    page.managers.length
  );
}

export function personPageEmpty(page: PersonPage): boolean {
  return (
    page.working.length === 0 &&
    page.assigned.length === 0 &&
    page.created.length === 0 &&
    page.agents.length === 0 &&
    page.managers.length === 0
  );
}
