import { type RouterHistory, useRouter } from "@tanstack/react-router";
import { type PlaceParams, placeParamsOf } from "./places/place-params.js";
import {
  ROUTED_PLACE,
  routedPlaceOf,
  useHistoryReading,
  useWindowPlace,
} from "./places/routed-places.js";
import type { TaskAt } from "./places/task-step.js";
import { savedTaskOf, savesStep } from "./places/window-steps.js";
import { useRouteAccess } from "./route-gates.js";

export interface TaskRoute {
  readonly at: TaskAt | undefined;
  readonly saved: string | undefined;
  readonly atNow: () => TaskAt | undefined;
  readonly savedNow: () => string | undefined;
  readonly workspaceNow: () => string | undefined;
  readonly onOpen: (at: TaskAt, takesStepless?: boolean) => void;
}

function savedTaskAt(history: RouterHistory): string | undefined {
  return savedTaskOf(history.location);
}

function taskAtParams(params: PlaceParams): TaskAt | undefined {
  const { workspace, taskId } = params;

  return workspace === undefined || taskId === undefined ? undefined : { workspace, task: taskId };
}

export function useTaskRoute(): TaskRoute {
  const router = useRouter();
  const access = useRouteAccess();
  const here = useWindowPlace();
  const at = here.place === ROUTED_PLACE.TASK ? taskAtParams(here.params) : undefined;
  const saved = useHistoryReading(savedTaskAt);

  const atNow = () => {
    const matches = router.matchRoutes(router.history.location.pathname);

    if (routedPlaceOf(matches, access) !== ROUTED_PLACE.TASK) return undefined;

    return taskAtParams(placeParamsOf(matches));
  };

  const savedNow = () => savedTaskOf(router.history.location);

  const workspaceNow = () =>
    placeParamsOf(router.matchRoutes(router.history.location.pathname)).workspace;

  const onOpen = (to: TaskAt, takesStepless = false) => {
    void router.navigate({
      to: "/$workspace/task/$taskId",
      params: { workspace: to.workspace, taskId: to.task },
      replace: takesStepless && !savesStep(router.history.location),
    });
  };

  return { at, saved, atNow, savedNow, workspaceNow, onOpen };
}
