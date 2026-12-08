import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { sendAct } from "../act.js";
import { heldTaskRetryMutation } from "../live-reads.js";
import { appStateQuery, selectFixtureStaged } from "../use-app-state.js";
import {
  type DescriptionEditMutation,
  descriptionEditMutation,
} from "./description-edit-mutation.js";

export function useDescriptionEdit(
  taskId: string | undefined,
): DescriptionEditMutation | undefined {
  const fixture = useQuery({ ...appStateQuery, select: selectFixtureStaged }).data === true;

  return useMemo(
    () =>
      taskId === undefined
        ? undefined
        : descriptionEditMutation(taskId, (request) =>
            fixture
              ? Promise.resolve({ failure: TASK_CALL_FAILURE.UNANSWERED })
              : sendAct(ACT_KIND.TASKS_EDIT, { taskId, edit: request }),
          ),
    [taskId, fixture],
  );
}

export function useDescriptionRetry(taskId: string | undefined): () => void {
  const { mutate } = useMutation(heldTaskRetryMutation());

  return useCallback(() => {
    if (taskId !== undefined) mutate({ taskId });
  }, [mutate, taskId]);
}
