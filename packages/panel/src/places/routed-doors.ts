import { taskLinkStep } from "@repo/features/link-grammar";
import type { TaskSummary } from "@repo/features/task-wire";
import { TASK_REGION } from "@repo/features/tasks-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAdminRoute } from "../admin/admin-route.js";
import type { AdminView } from "../admin/routing.js";
import { useAutomationsOpen } from "../automations-route.js";
import { useInboxRoute } from "../inbox-route.js";
import { useSettingsPreload } from "../settings-link.js";
import { useSteadyDoor } from "../steady-door.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import { askInboxFeed } from "../tasks/inbox-feed-asked.js";
import { keptForOpening } from "../tasks/message-search-kept.js";
import type { InboxChoice, TasksControl } from "../tasks/use-tasks-tab.js";
import { useVersionHistoryExits } from "../version-history-route.js";
import {
  useBoardRoute,
  useDraftsRoute,
  usePersonPreload,
  useSearchRoute,
} from "../workspace-routes.js";
import { useBackOr } from "./narrow-backs.js";
import { useRoutedMemory } from "./routed-exits.js";
import { ROUTED_PLACE, useWindowPlace } from "./routed-places.js";

const NOTHING = (): void => undefined;

function stepOf(workspace: Pick<Workspace, "id" | "slug">): string {
  return workspace.slug ?? workspace.id;
}

export interface VersionHistoryAddress {
  readonly workspace: string;
  readonly task: string;
}

export type VersionHistoryHeld = Pick<TasksControl, "region" | "workspaces" | "workspace"> & {
  readonly task: (taskId: string) => TaskSummary | undefined;
};

export function versionHistoryAddressOf(
  held: VersionHistoryHeld,
  taskId: string,
  named?: string,
): VersionHistoryAddress | undefined {
  const { region } = held;

  const task =
    held.task(taskId) ??
    (region.kind === TASK_REGION.READY && region.task.id === taskId ? region.task : undefined);

  const home = held.workspaces.find((each) => each.id === task?.workspaceId);
  const listedStep = held.workspace === undefined ? undefined : stepOf(held.workspace);
  const under = home === undefined ? (named ?? task?.workspaceId ?? listedStep) : stepOf(home);

  return under === undefined
    ? undefined
    : { workspace: under, task: task === undefined ? taskId : taskLinkStep(task) };
}

export interface BoardDoor {
  readonly open: () => void;
  readonly preload: () => void;
}

function movedOn(action: { readonly type: string }): boolean {
  return action.type !== "REPLACE";
}

export function useBoardDoor(tasks: Pick<TasksControl, "placeLeave" | "workspace">): BoardDoor {
  const route = useBoardRoute();
  const { history } = useRouter();
  const { placeLeave, workspace } = tasks;
  const [held, hold] = useState(false);
  const listed = workspace === undefined ? undefined : stepOf(workspace);
  const here = useWindowPlace();
  const homeUnnamed = here.place === ROUTED_PLACE.HOME && here.params.workspace === undefined;

  useEffect(() => {
    if (!held) return undefined;

    return history.subscribe(({ action }) => {
      if (movedOn(action)) hold(false);
    });
  }, [held, history]);

  useEffect(() => {
    if (!held || listed === undefined || homeUnnamed) return;
    hold(false);
    route.onOpen(listed);
  }, [held, listed, homeUnnamed]);

  return {
    open: () =>
      placeLeave.arrive(() => {
        if (listed === undefined) hold(true);
        else route.onOpen(listed);
      }, NOTHING),
    preload: () => {
      if (listed !== undefined) route.onPreload(listed);
    },
  };
}

export interface DraftsDoor {
  readonly open: () => void;
}

export function useDraftsDoor(tasks: Pick<TasksControl, "placeLeave" | "workspace">): DraftsDoor {
  const route = useDraftsRoute();
  const { placeLeave, workspace } = tasks;

  return {
    open: () =>
      placeLeave.arrive(() => {
        if (workspace !== undefined) route.onOpen(stepOf(workspace));
      }, NOTHING),
  };
}

export interface SearchDoor {
  readonly open: (typed: string) => void;
  readonly reopen: () => void;
}

export function useSearchDoor(tasks: Pick<TasksControl, "placeLeave" | "workspace">): SearchDoor {
  const route = useSearchRoute();
  const { messageSearch } = useRoutedMemory();
  const { placeLeave, workspace } = tasks;

  return {
    open: (typed) =>
      placeLeave.arrive(() => {
        if (workspace === undefined) return;
        messageSearch.setState((kept) => keptForOpening(kept, typed));
        route.onOpen(stepOf(workspace));
      }, NOTHING),
    reopen: () =>
      placeLeave.arrive(() => {
        if (workspace !== undefined) route.onOpen(stepOf(workspace));
      }, NOTHING),
  };
}

export interface PersonDoor {
  readonly preload: (userId: string, workspaceId?: string) => void;
}

export function usePersonDoor(tasks: Pick<TasksControl, "workspace" | "workspaces">): PersonDoor {
  const preload = usePersonPreload();
  const { workspace, workspaces } = tasks;

  return {
    preload: (userId, workspaceId) => {
      const home = workspaces.find((each) => each.id === workspaceId) ?? workspace;

      if (home !== undefined) preload(userId, stepOf(home));
    },
  };
}

export interface AdminDoor {
  readonly open: (view?: AdminView) => void;
  readonly back: (view: AdminView) => void;
  readonly preload: () => void;
}

export function useAdminDoor(tasks: Pick<TasksControl, "placeLeave" | "workspace">): AdminDoor {
  const { placeLeave, workspace } = tasks;

  const route = useAdminRoute({
    listedSlug: () => (workspace === undefined ? undefined : stepOf(workspace)),
  });

  const backOr = useBackOr();

  return {
    open: (view) => placeLeave.arrive(() => route.onOpen(view), NOTHING),
    back: (view) => backOr(() => placeLeave.arrive(() => route.onOpen(view, true), NOTHING)),
    preload: route.onPreload,
  };
}

export interface AutomationsDoor {
  readonly open: (place?: AutomationsPlace) => void;
  readonly back: (to?: AutomationsPlace) => void;
  readonly preload: () => void;
}

export function useAutomationsDoor(
  tasks: Pick<TasksControl, "placeLeave" | "workspace">,
): AutomationsDoor {
  const route = useAutomationsOpen();
  const { placeLeave, workspace } = tasks;
  const backOr = useBackOr();

  const listed = workspace === undefined ? undefined : stepOf(workspace);

  const open = (place: AutomationsPlace, under: string | undefined, inPlace: boolean) =>
    placeLeave.arrive(() => {
      if (under !== undefined) route.onOpen(place, under, inPlace);
    }, NOTHING);

  return {
    open: useSteadyDoor((place: AutomationsPlace = { kind: AUTOMATIONS_PAGE.LIST }) =>
      open(place, listed, false),
    ),
    back: useSteadyDoor((to: AutomationsPlace = { kind: AUTOMATIONS_PAGE.LIST }) =>
      backOr(() => open(to, listed ?? route.standingInNow(), true)),
    ),
    preload: () => {
      if (listed !== undefined) route.onPreload({ kind: AUTOMATIONS_PAGE.LIST }, listed);
    },
  };
}

export interface SettingsDoor {
  readonly preload: () => void;
}

export function useSettingsDoor(tasks: Pick<TasksControl, "workspace">): SettingsDoor {
  const preload = useSettingsPreload();
  const { workspace } = tasks;

  return { preload: () => preload(workspace?.slug ?? undefined) };
}

export interface InboxDoor {
  readonly open: () => void;
  readonly openItem: (chosen: InboxChoice) => void;
  readonly choose: (chosen: InboxChoice) => void;
}

export function useInboxDoor(tasks: Pick<TasksControl, "placeLeave" | "workspace">): InboxDoor {
  const route = useInboxRoute();
  const { placeLeave, workspace } = tasks;
  const { open: standing } = route;

  const stand = (chosen: InboxChoice | undefined) => {
    if (workspace === undefined) return;
    const step = stepOf(workspace);

    placeLeave.arrive(
      () => {
        if (chosen === undefined) route.onOpen(step);
        else route.onGoTo(chosen, step);
      },
      () => {
        if (chosen !== undefined) route.onHold(chosen);
      },
    );
  };

  return {
    open: () => {
      if (standing) askInboxFeed();
      stand(undefined);
    },
    openItem: (chosen) => stand(chosen),
    choose: (chosen) => route.onChoose(chosen),
  };
}

export interface VersionHistoryDoor {
  readonly back: () => void;
  readonly preload: (taskId: string) => void;
}

export function useVersionHistoryDoor(
  tasks: Pick<TasksControl, "region" | "workspaces" | "workspace">,
): VersionHistoryDoor {
  const route = useVersionHistoryExits();
  const listed = useTaskListCollections().tasks;
  const backOr = useBackOr();

  return {
    back: () => backOr(route.onGiveWay),
    preload: (taskId) => {
      const address = versionHistoryAddressOf({ ...tasks, task: (id) => listed.get(id) }, taskId);

      if (address !== undefined) route.onPreload(address.workspace, address.task);
    },
  };
}
