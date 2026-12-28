import { useRouter } from "@tanstack/react-router";
import { overPushed, type PushedPullRequest } from "../tasks/pushed-pull-request.js";
import { PULL_REQUEST_VIEW } from "../tasks/task-tab-model.js";
import { useRoutedExits } from "./routed-exits.js";
import { NARROW_BACK, type RoutedPlace } from "./routed-places.js";
import type { ManagerStep, SideStep, TaskStep } from "./task-step.js";

export type BackStep =
  | { readonly address: string; readonly side?: SideStep; readonly manager?: ManagerStep }
  | { readonly task: TaskStep };

export interface StepsBehind {
  readonly backTo: (to: BackStep) => boolean;
  readonly upTo: (to: BackStep, stand: () => void) => void;
  readonly stepBack: () => boolean;
}

interface PaneOver {
  readonly routed: boolean;
  readonly taskId: string | undefined;
}

export interface NarrowBacks {
  readonly list: (place: RoutedPlace, list: string | undefined, stand: () => void) => void;
  readonly pane: (over: PaneOver, shut: () => void) => void;
  readonly pushed: (over: PaneOver, pushed: PushedPullRequest, stand: () => void) => void;
}

function stepIn(place: RoutedPlace, narrow: boolean): boolean {
  return (
    place.narrowBack === NARROW_BACK.EVERY_ROOM ||
    (narrow && place.narrowBack === NARROW_BACK.NARROW_ROOM)
  );
}

export function useBackOr(): (stand: () => void) => void {
  const exits = useRoutedExits();

  return (stand) => {
    if (!exits.behind.stepBack()) stand();
  };
}

export function useBackToOr(): (to: BackStep, stand: () => void) => void {
  const exits = useRoutedExits();

  return (to, stand) => {
    if (!exits.behind.backTo(to)) stand();
  };
}

export function useNarrowBacks(narrow: boolean): NarrowBacks {
  const exits = useRoutedExits();
  const router = useRouter();

  return {
    list: (place, list, stand) => {
      if (!stepIn(place, narrow) || list === undefined || !exits.behind.stepBack()) stand();
    },
    pane: (over, shut) => {
      if (over.routed) {
        const standing = { address: router.history.location.href, side: null };

        if (!narrow || !exits.behind.backTo(standing)) shut();

        return;
      }

      if (over.taskId === undefined || !narrow) {
        shut();

        return;
      }

      exits.behind.upTo(
        { task: { taskId: over.taskId, panel: { open: false, tab: undefined } } },
        shut,
      );
    },
    pushed: (over, pushed, stand) => {
      if (over.routed || over.taskId === undefined || !narrow) {
        stand();

        return;
      }

      const { view } = overPushed(pushed);

      const panel = {
        open: true,
        tab: pushed.tab,
        pushed: view === PULL_REQUEST_VIEW.CONVERSATION ? undefined : view,
      };

      exits.behind.upTo({ task: { taskId: over.taskId, panel } }, stand);
    },
  };
}
