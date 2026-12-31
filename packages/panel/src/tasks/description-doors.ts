import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { heldTaskQuery, useLiveReadSource } from "@repo/host/react";
import { useCallback, useMemo } from "react";
import { sendAct } from "../act.js";
import { selectFixtureStaged, useAppStateSlice } from "../use-app-state.js";
import {
  type DescriptionEditMutation,
  descriptionEditMutation,
} from "./description-edit-mutation.js";

export function useDescriptionEdit(
  taskId: string | undefined,
): DescriptionEditMutation | undefined {
  const fixture = useAppStateSlice(selectFixtureStaged) === true;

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
  const sourceOf = useLiveReadSource();

  return useCallback(
    () =>
      void sourceOf(heldTaskQuery(taskId))
        .retry()
        .catch(() => undefined),
    [sourceOf, taskId],
  );
}
