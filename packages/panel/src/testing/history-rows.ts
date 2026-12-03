/**
 * history-rows.ts -- the task list's rows a test stands on: by id over a list, or as the window's collections fed from the Tasks tab a test stands.
 */

import type { TaskSummary } from "@repo/features/task-wire";
import type { TaskRows } from "../undo-stack.js";

/** The rows a task's row write reads over `tasks` alone, as a list with no agent followed, no task open, and no plan held draws them. */
export function listedTaskRows(tasks: readonly TaskSummary[]): TaskRows {
  return {
    listed: (taskId) => tasks.find((task) => task.id === taskId),
    agents: () => undefined,
    agentPins: [],
    activeTaskId: undefined,
    held: undefined,
  };
}
