import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { pullRequestsOfTask } from "@repo/features/task-agents-model";
import type { TaskPullRequests, TaskSummary } from "@repo/features/task-wire";
import type { AppInboxTask } from "@repo/host/app-state";

const OPEN_PULL_REQUEST: ReadonlySet<string> = new Set([
  PULL_REQUEST_STATE.OPEN,
  PULL_REQUEST_STATE.DRAFT,
]);

export interface RunTasksHeld {
  readonly unread: (task: TaskSummary) => boolean;
  readonly inbox: readonly Pick<AppInboxTask, "taskId">[];
  readonly shown: (taskId: string) => boolean;
  readonly pullRequests: readonly TaskPullRequests[] | undefined;
}

export function withoutFinishedRunTasks(
  tasks: readonly TaskSummary[],
  held: RunTasksHeld,
): readonly TaskSummary[] {
  const waiting = new Set(held.inbox.map((item) => item.taskId));

  return tasks.filter(
    (task) =>
      task.madeByRun !== true ||
      (task.agents?.working ?? 0) > 0 ||
      held.shown(task.id) ||
      held.unread(task) ||
      waiting.has(task.id) ||
      pullRequestsOfTask(held.pullRequests, task.id).some((pullRequest) =>
        OPEN_PULL_REQUEST.has(pullRequest.state),
      ),
  );
}
