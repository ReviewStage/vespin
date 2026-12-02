/**
 * manager-of-agent.ts -- the Manager an agent works under: its task's Manager, else the Manager that started it.
 *
 * A task names its Manager in a field of its own (`TaskSummary.manager`),
 * apart from its human assignee, so an agent on a task works under that
 * Manager whoever started it. An agent on a task under none, or on no task,
 * works under the agent that started it where that agent is a Manager
 * (`startedByAgentId`), and under none otherwise. Every surface that groups
 * agents by their Manager asks this one rule, so two of them never place
 * one agent apart.
 */

import type { TaskSummary } from "./task-wire.js";

/** What of an agent names its Manager: its task, and the agent that started it. */
export interface ManagedAgent {
  readonly taskId: string | null;
  readonly startedByAgentId?: string | undefined;
}

/**
 * The id of the Manager `agent` works under: its task's Manager, where
 * `taskById` holds its task and the task is under one; else its starter,
 * where `managerIds` names the starter a Manager; else none.
 */
export function managerOfAgent(
  agent: ManagedAgent,
  taskById: ReadonlyMap<string, Pick<TaskSummary, "manager">>,
  managerIds: ReadonlySet<string>,
): string | undefined {
  const taskManager =
    agent.taskId === null ? undefined : taskById.get(agent.taskId)?.manager?.agentId;

  if (taskManager !== undefined) return taskManager;
  const starter = agent.startedByAgentId;

  return starter !== undefined && managerIds.has(starter) ? starter : undefined;
}
