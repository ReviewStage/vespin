/**
 * routed-doors.ts -- the doors into and out of the Board, a person's page, Admin, the Automations pages, the Inbox, and a version history, each its route's move held by the window's leave guard.
 *
 * A routed place's open and close are its route's moves (`workspace-routes.ts`,
 * `admin/admin-route.ts`, `automations-route.ts`, `inbox-route.ts`)
 * made through the window's leave guard (`PlaceLeave.arrive`): a move to the
 * place already standing, which navigates nowhere, still asks while a page
 * holds unsaved work, as a move away would, and a close is the router's move
 * to the place the window's state says (`routed-exits.ts`'s `leave`), which
 * the router's blocker holds as it holds an open. Any surface calls
 * one with the Tasks tab's guard and the workspace it lists, and nothing else
 * threaded through. Opening a person's page lists their workspace first,
 * which only the Tasks tab can, so that door is the tab's (`onOpenPerson`).
 * Admin's close and read ahead are its route's own, unasked, as they have
 * always been, and so are the moves within the Inbox standing: choosing a
 * row's item and widening its list. Going back to the Inbox's list from its
 * item is the tab's (`TasksControl.inboxView.onClear`), which takes the
 * Inbox's way back through the window's history (`narrow-backs.ts`).
 * A version history's close and read ahead are its route's own, unasked, as
 * they have always been; opening one opens its task under it and seeks the
 * version a save made, which only the Tasks tab can, so that door is the
 * tab's (`TasksControl.onOpenHistory`).
 */

import { taskLinkStep } from "@repo/features/link-grammar";
import type { TaskSummary } from "@repo/features/task-wire";
import { TASK_REGION } from "@repo/features/tasks-model";
import type { Workspace } from "@repo/features/workspace-wire";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useAdminRoute } from "../admin/admin-route.js";
import type { AdminView } from "../admin/routing.js";
import { useAutomationsOpen } from "../automations-route.js";
import { type InboxAt, useInboxRoute } from "../inbox-route.js";
import { beginPanelSpan, PANEL_SPAN } from "../panel-spans.js";
import { useSteadyDoor } from "../steady-door.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import { askInboxFeed } from "../tasks/inbox-feed-asked.js";
import type { InboxChoice, TasksControl } from "../tasks/use-tasks-tab.js";
import { useVersionHistoryExits } from "../version-history-route.js";
import { useBoardRoute, usePersonRoute } from "../workspace-routes.js";
import { useBackOr } from "./narrow-backs.js";
import { ROUTED_PLACE, useWindowPlace } from "./routed-places.js";

/** A way of landing that does nothing more than the move. */
const NOTHING = (): void => undefined;

/** The step a workspace's address names it by: its slug, or its id where an older service answered none. */
function stepOf(workspace: Pick<Workspace, "id" | "slug">): string {
  return workspace.slug ?? workspace.id;
}

/** Where a version history's address names its task: its workspace's step, and the task's own step in it. */
export interface VersionHistoryAddress {
  readonly workspace: string;
  readonly task: string;
}

/** What a version history's address is named from: the task list's task by id, the open document, and the workspaces. */
export type VersionHistoryHeld = Pick<TasksControl, "region" | "workspaces" | "workspace"> & {
  /** The task the list holds under `taskId`; none where it holds none. */
  readonly task: (taskId: string) => TaskSummary | undefined;
};

/**
 * The address of `taskId`'s version history, named as its links name it, under its workspace: the one `named` where the
 * window holds no such task, else the listed one; a workspace not yet read is named by its id, as a link names one.
 */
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

/** The listed workspace's Board: the press that opens it, and its read ahead of a press. */
export interface BoardDoor {
  /** Opens the listed workspace's Board; while none is listed yet, once one is, unless the window moves first. */
  readonly open: () => void;
  /** Reads the Board ahead of a press the pointer says is coming. */
  readonly preload: () => void;
}

/** A history move that leaves the place a press was made from: anything but a replace, which only names it anew, as Home's turn to the listed workspace does. */
function movedOn(action: { readonly type: string }): boolean {
  return action.type !== "REPLACE";
}

/**
 * The Board's doors, under the listed workspace as the tab stands. Note that
 * a press while the workspaces are still being read is held rather than
 * dropped, and opens the Board once one is listed, so Tasks pressed over the
 * loading sidebar never feels dead; the window moving on before then, by a
 * push or a step back or forth, drops it, since the press was made for the
 * place it left. Home standing at `/app`, under no workspace, is waited out: the
 * tab turns it to the listed workspace's Home in the step's place as the
 * workspace lands, after the effects of the parts under it, so the Board
 * opens on the turn's draw rather than being turned away by it.
 */
export function useBoardDoor(tasks: Pick<TasksControl, "placeLeave" | "workspace">): BoardDoor {
  const route = useBoardRoute();
  const { history } = useRouter();
  const { placeLeave, workspace } = tasks;
  const [held, hold] = useState(false);
  const listed = workspace === undefined ? undefined : stepOf(workspace);
  const here = useWindowPlace();
  const homeUnnamed = here.place === ROUTED_PLACE.HOME && here.params.workspace === undefined;

  // A held press is dropped by the window's first move on.
  useEffect(() => {
    if (!held) return undefined;

    return history.subscribe(({ action }) => {
      if (movedOn(action)) hold(false);
    });
  }, [held, history]);

  // A held press opens the Board as soon as a workspace is listed.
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

/** A person's page: its read ahead of a press. */
export interface PersonDoor {
  /** Reads their page ahead of a press the pointer says is coming, in `workspaceId`, or the listed workspace where none is named. */
  readonly preload: (userId: string, workspaceId?: string) => void;
}

/** A person's page's doors, the listed workspace as the tab stands its home where a press names none. */
export function usePersonDoor(tasks: Pick<TasksControl, "workspace" | "workspaces">): PersonDoor {
  const route = usePersonRoute();
  const { workspace, workspaces } = tasks;

  return {
    preload: (userId, workspaceId) => {
      const home = workspaces.find((each) => each.id === workspaceId) ?? workspace;

      if (home !== undefined) route.onPreload(userId, stepOf(home));
    },
  };
}

/** Admin: the press that opens it, and its read ahead of a press. */
export interface AdminDoor {
  /** Opens the place on `view`, on the Overview where none is named, under the workspace it stands in, else the listed one. */
  readonly open: (view?: AdminView) => void;
  /** A page's ‹ back to its section `view`: one step back, else the section in the page's step (`useBackOr`). */
  readonly back: (view: AdminView) => void;
  /** Reads the place ahead of a press the pointer says is coming, its chunk, charts and all. */
  readonly preload: () => void;
}

/** Admin's doors, under the listed workspace as the tab stands. */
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

/** The Automations pages: the press that opens them. */
export interface AutomationsDoor {
  /** Opens the page asked for, the list where none is, under the listed workspace; nothing while none is listed. */
  readonly open: (place?: AutomationsPlace) => void;
  /** A page's ‹ back to the list: one step back, else the list in the page's step (`useBackOr`), under the listed workspace, else the one standing. */
  readonly back: () => void;
}

/** The Automations pages' doors, under the listed workspace as the tab stands. */
export function useAutomationsDoor(
  tasks: Pick<TasksControl, "placeLeave" | "workspace">,
): AutomationsDoor {
  // Note that the doors read where the window stands as they are pressed, so the page holding them is drawn again for no move of the window.
  const route = useAutomationsOpen();
  const { placeLeave, workspace } = tasks;
  const backOr = useBackOr();

  const listed = workspace === undefined ? undefined : stepOf(workspace);

  // Opens `place` under the workspace whose step is `under`, as a step of its own or in the step's place where `inPlace`.
  const open = (place: AutomationsPlace, under: string | undefined, inPlace: boolean) =>
    placeLeave.arrive(() => {
      if (under !== undefined) route.onOpen(place, under, inPlace);
    }, NOTHING);

  // Note that the doors are steady, so a place holding them, as the window's automations around every page, holds too.
  return {
    open: useSteadyDoor((place: AutomationsPlace = { kind: AUTOMATIONS_PAGE.LIST }) =>
      open(place, listed, false),
    ),
    // Note that a page linked to while the workspaces could not be read lists none, so its back opens the list under the
    // workspace its address names, rather than nowhere.
    back: useSteadyDoor(() =>
      backOr(() => open({ kind: AUTOMATIONS_PAGE.LIST }, listed ?? route.standingInNow(), true)),
    ),
  };
}

/** The window's Inbox: the presses that open it, choose in it, widen its list, and leave it. */
export interface InboxDoor {
  /** Opens the Inbox on nothing chosen, every task's items listed. */
  readonly open: () => void;
  /** Opens the Inbox on `chosen`, from wherever the window stands, keeping the narrowing of the Inbox standing for an item of the task it is narrowed to. */
  readonly openItem: (chosen: InboxChoice) => void;
  /** Chooses `chosen` in the Inbox standing, as a row's press does. */
  readonly choose: (chosen: InboxChoice) => void;
  /** Lists every task's items again, where the list is narrowed to one. */
  readonly widen: () => void;
}

/** The Inbox's doors, under the listed workspace as the tab stands. */
export function useInboxDoor(tasks: Pick<TasksControl, "placeLeave" | "workspace">): InboxDoor {
  const route = useInboxRoute();
  const { placeLeave, workspace } = tasks;
  const { open: standing, narrowed } = route;

  // Note that it opens on nothing chosen, so one column shows the list and two an empty pane beside it (`inbox-columns.ts`),
  // and that where the item chosen stands is held once the move lands, so a move kept at a page's leave ask holds nothing.
  const stand = (keepNarrowing: boolean, chosen: InboxChoice | undefined) => {
    if (workspace === undefined) return;

    const at: InboxAt = {
      workspace: stepOf(workspace),
      narrowed: keepNarrowing ? narrowed : undefined,
    };

    placeLeave.arrive(
      () => {
        if (chosen === undefined) route.onOpen(at);
        else route.onGoTo(chosen, at);
      },
      () => {
        // Note that the Inbox already open has no opening to time.
        if (!standing) beginPanelSpan(PANEL_SPAN.INBOX_OPEN);

        if (chosen !== undefined) route.onHold(chosen);
      },
    );
  };

  return {
    open: () => {
      // Note that the Inbox pressed while it stands is the reader asking for it up to date.
      if (standing && narrowed === undefined) askInboxFeed();
      stand(false, undefined);
    },
    openItem: (chosen) => stand(true, chosen),
    choose: (chosen) => route.onChoose(chosen),
    widen: route.onWiden,
  };
}

/** A version history: the way out of it, and its read ahead of a press. */
export interface VersionHistoryDoor {
  /** The way out's ‹: one step back, else the history's task in its step (`useBackOr`). */
  readonly back: () => void;
  /** Reads the history of `taskId` ahead of a press the pointer says is coming. */
  readonly preload: (taskId: string) => void;
}

/** A version history's doors, its task named as the tab holds it. */
export function useVersionHistoryDoor(
  tasks: Pick<TasksControl, "region" | "workspaces" | "workspace">,
): VersionHistoryDoor {
  // Note that the doors read where the history stands as they are pressed, so the page holding them is drawn again for no move of the window.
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
