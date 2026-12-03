import type { ListedAgent } from "@repo/features/agent-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { type ListMove, movesBetween } from "./list-moves.js";

export interface TaskListDrawn {
  readonly tasks: readonly TaskSummary[];
  readonly taskAgents: readonly ListedAgent[];
}

export type TaskListMoved =
  | { readonly whole: true; readonly drawn: TaskListDrawn }
  | {
      readonly whole: false;
      readonly tasks: readonly ListMove<TaskSummary>[];
      readonly agents: readonly ListMove<ListedAgent>[];
    };

export function taskListMoved(
  before: TaskListDrawn | undefined,
  after: TaskListDrawn,
): TaskListMoved {
  const tasks = before && movesBetween(before.tasks, after.tasks);
  const agents = before && movesBetween(before.taskAgents, after.taskAgents);

  if (tasks === undefined || agents === undefined) return { whole: true, drawn: after };

  return { whole: false, tasks: tasks.moves, agents: agents.moves };
}
