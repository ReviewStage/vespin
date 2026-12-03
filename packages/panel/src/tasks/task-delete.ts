import { DELETE_FAILED_NOTE } from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { mutationOptions, useQuery } from "@tanstack/react-query";
import { type ActedResult, askKept, sendAct } from "../act.js";
import { appStateQuery, selectFixtureStaged } from "../use-app-state.js";

const DELETE_REFUSED: ActionResult = {
  status: ACTION_RESULT_STATUS.REJECTED,
  reason: DELETE_FAILED_NOTE,
};

function taskDeleteMutation(run: (taskId: string) => Promise<ActedResult>) {
  return mutationOptions({ mutationKey: [ACT_KIND.TASKS_DELETE], mutationFn: run });
}

function tasksDeleteMutation(run: (taskId: string) => Promise<ActedResult>) {
  return mutationOptions({
    mutationKey: [ACT_KIND.TASKS_DELETE],
    mutationFn: (taskIds: readonly string[]) => Promise.all(taskIds.map(run)),
  });
}

function useDeleteSend(): (taskId: string) => Promise<ActedResult> {
  const fixture = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;

  return async (taskId) => {
    if (fixture) return DELETE_REFUSED;
    const deleted = await askKept(sendAct(ACT_KIND.TASKS_DELETE, { taskId }));

    if (deleted.kept) return { status: ACTION_RESULT_STATUS.ACCEPTED };

    return { ...DELETE_REFUSED, cause: deleted.cause };
  };
}

export function useTaskDelete() {
  return taskDeleteMutation(useDeleteSend());
}

export function useTasksDelete() {
  return tasksDeleteMutation(useDeleteSend());
}
