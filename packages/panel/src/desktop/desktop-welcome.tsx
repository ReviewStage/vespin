import { eq, useLiveQuery } from "@tanstack/react-db";
import { useTaskListCollections } from "../task-list-collections.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";

export function useListsTask(workspaceId: string | undefined): boolean {
  const { tasks } = useTaskListCollections();

  return (
    useLiveQuery({
      query: (q) => {
        const every = q.from({ task: tasks });

        return (
          workspaceId === undefined
            ? every
            : every.where(({ task }) => eq(task.workspaceId, workspaceId))
        )
          .select(({ task }) => ({ id: task.id }))
          .findOne();
      },
    }).data !== undefined
  );
}

function hadTasks(
  tasks: Pick<TasksControl, "taskWorkspaces">,
  workspaceId: string | undefined,
  listed: boolean,
): boolean {
  const said = tasks.taskWorkspaces;

  if (listed || said === undefined) return listed;

  return workspaceId === undefined ? said.length > 0 : said.includes(workspaceId);
}

export function welcomed(
  tasks: Pick<TasksControl, "signedIn" | "listRead" | "taskWorkspaces">,
  listed: boolean,
): boolean {
  return tasks.signedIn && tasks.listRead && !hadTasks(tasks, undefined, listed);
}
