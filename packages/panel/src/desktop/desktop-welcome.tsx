import { eq, useLiveQuery } from "@tanstack/react-db";
import { useTaskListCollections } from "../task-list-collections.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";

/**
 * desktop-welcome.tsx -- whether an account is new: signed in, its task list read, and nothing of its own yet, which setup's steps are for.
 */

/**
 * Whether the task list holds a task in the workspace named, or in any while
 * none is: one live query over the task collection (`findOne`), which
 * selects the id alone, so a delivery moving a task, the one found among
 * them, draws the reader again only where the answer moves.
 */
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

/**
 * Whether the account has ever had a task in the workspace named, or in any
 * while none is: whether the list holds one (`listed`, `useListsTask`), else
 * the service's word where it has said (`TasksControl.taskWorkspaces`),
 * since the list may hold none of a workspace's old and finished tasks.
 */
function hadTasks(
  tasks: Pick<TasksControl, "taskWorkspaces">,
  workspaceId: string | undefined,
  listed: boolean,
): boolean {
  const said = tasks.taskWorkspaces;

  if (listed || said === undefined) return listed;

  return workspaceId === undefined ? said.length > 0 : said.includes(workspaceId);
}

/** Whether the welcome stands: an account signed in whose task list landed, never having had a task in any workspace, `listed` saying whether the list holds any (`useListsTask`). */
export function welcomed(
  tasks: Pick<TasksControl, "signedIn" | "listRead" | "taskWorkspaces">,
  listed: boolean,
): boolean {
  return tasks.signedIn && tasks.listRead && !hadTasks(tasks, undefined, listed);
}
