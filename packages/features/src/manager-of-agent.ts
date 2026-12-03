import type { TaskSummary } from "./task-wire.js";

export interface ManagedAgent {
  readonly taskId: string | null;
  readonly startedByAgentId?: string | undefined;
}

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
