import type { TaskSummary } from "@repo/features/task-wire";
import type { TaskRows } from "../undo-stack.js";

export function listedTaskRows(tasks: readonly TaskSummary[]): TaskRows {
  return {
    listed: (taskId) => tasks.find((task) => task.id === taskId),
    agents: () => undefined,
    agentPins: [],
    activeTaskId: undefined,
    held: undefined,
  };
}
