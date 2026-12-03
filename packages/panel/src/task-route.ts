import { useRouter } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { type PlaceParams, placeParamsOf } from "./places/place-params.js";
import { ROUTED_PLACE, routedPlaceOf, useWindowPlace } from "./places/routed-places.js";
import type { TaskAt } from "./places/task-step.js";
import { savedTaskOf, savesStep } from "./places/window-steps.js";
import { useRouteAccess } from "./route-gates.js";

export interface TaskRoute {
  readonly at: TaskAt | undefined;
  readonly saved: string | undefined;
  readonly atNow: () => TaskAt | undefined;
  readonly savedNow: () => string | undefined;
  readonly workspaceNow: () => string | undefined;
  readonly onOpen: (at: TaskAt, takesStepless?: boolean, inPlace?: boolean) => void;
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
  const { history } = router;
  const saved = useSyncExternalStore(history.subscribe, () => savedTaskOf(history.location));

  const atNow = () => {
    const matches = router.matchRoutes(router.history.location.pathname);

    if (routedPlaceOf(matches, access) !== ROUTED_PLACE.TASK) return undefined;

    return taskAtParams(placeParamsOf(matches));
  };

  const savedNow = () => savedTaskOf(router.history.location);

  const workspaceNow = () =>
    placeParamsOf(router.matchRoutes(router.history.location.pathname)).workspace;

  const onOpen = (to: TaskAt, takesStepless = false, inPlace = false) => {
    void router.navigate({
      to: "/$workspace/task/$taskId",
      params: { workspace: to.workspace, taskId: to.task },
      replace: inPlace || (takesStepless && !savesStep(router.history.location)),
    });
  };

  return { at, saved, atNow, savedNow, workspaceNow, onOpen };
}
