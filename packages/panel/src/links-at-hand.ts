import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  type ReadLink,
  taskLinkStep,
  withTaskId,
} from "@repo/features/link-grammar";
import type { PagePlace } from "@repo/features/page-wire";
import { TASK_REGION } from "@repo/features/tasks-model";
import type { Workspace } from "@repo/features/workspace-wire";
import type { SettingsSubPage, SettingsView } from "@repo/settings/settings-views";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { STRIP_TAB_KIND } from "@repo/ui/tab-strip-model";
import { Predicate } from "effect";
import type { AdminView } from "./admin/routing.js";
import { useAppCommand } from "./app-commands.js";
import { LINK_COPY, useCopyToast } from "./copy-feedback.js";
import { useHoldChordLinks } from "./copy-link-item.js";
import type { RoutedPlace } from "./places/routed-places.js";
import { SHELL_ROOM, type ShellRoom } from "./shell-room.js";
import { type TaskListRows, useTaskListRows } from "./task-list-collections.js";
import { stripTabLink } from "./tasks/strip-tab-kinds.js";
import type { SidePanelTab } from "./tasks/use-side-panel.js";
import type { InboxChoice, TasksControl } from "./tasks/use-tasks-tab.js";
// oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
import { type RoutedViews, useRoutedViews } from "./workspace-routes.js";

/**
 * links-at-hand.ts -- the links the window can copy right now: what is open or focused, the most specific first.
 *
 * ⇧⌘C copies the first, as Linear's chord copies the open issue's, and the
 * command palette offers each as "Copy link to <thing>". Most specific
 * first: the tab of the side panel where the keyboard is in it or the panel
 * fills the window, else the
 * work column's agent, then the side panel's tab, then the task under them;
 * what stands in the plan's place (an agent's address, the Inbox on an item,
 * an automation, an Admin view) before the list it is in; and a page of Settings
 * while Settings stands. A tab with nothing of its own to link to, a
 * file's, the board, the code, the Inbox, or a terminal, is passed over for
 * the task, and so is the plan's, whose link is the task's.
 * Each link is written under its workspace's slug, or its id until the
 * workspaces are read, as a task's own is, and names a task by its number
 * where it has one (`taskLinkStep`); an Inbox item by its id alone. A place whose workspace is
 * known by neither, as with no workspace listed, has no link, since a link
 * with no workspace would name a path of none.
 *
 * One of them names the step the window stands on, as its history counts
 * steps (`places/window-history.ts`): the task, or its version while its
 * version history stands, the home page, the Board, the Inbox, an agent's or
 * a person's page, an automation or the list, the Admin place's view, or a
 * page of Settings. The history writes that link as the step's address, so
 * the address and Copy link never disagree. A new automation's page has
 * none. A narrow
 * room, which shows one pane at a time, names the pane it shows as the
 * step: the side panel's tab over the plan, where the tab has a link, the
 * Inbox's item standing alone (as it is in an Inbox showing one column by
 * its own width, in a room still wide), Settings' page list, whose link
 * names no page, and the Admin
 * place's section list, whose link names no view.
 *
 * An Inbox narrowed to a task has the task's Inbox link,
 * `/inbox/task/<taskId>`, in the Inbox's.
 */

/** The side panel's own element, inside which the keyboard makes its tab the thing at hand. */
const SIDE_PANEL_SELECTOR = ".side-panel";

/** What a link at hand is called where it is offered: "Copy link to <thing>". */
export const LINK_THING = {
  HOME: "Home",
  BOARD: "Tasks",
  TASK: "task",
  VERSION: "version",
  PAGE: "page",
  AGENT: "agent",
  WORKER: "worker",
  INBOX: "Inbox",
  INBOX_ITEM: "Inbox item",
  AUTOMATIONS: "Automations",
  AUTOMATION: "automation",
  SETTINGS: "settings page",
  PERSON: "profile",
  ADMIN: "Admin",
  ADMIN_PAGE: "admin page",
} as const;

export type LinkThing = (typeof LINK_THING)[keyof typeof LINK_THING];

/** A link the window can copy: the place, under its workspace, what it is called, its name where the window holds one, and whether it names the step the window stands on. */
export interface LinkAtHand {
  readonly link: ReadLink;
  readonly thing: LinkThing;
  readonly name?: string | undefined;
  /** Whether it names the step the window stands on, rather than something open within it or the task under it. */
  readonly step?: boolean;
}

/** Where the window stands beyond the Plans tab: Settings on a page, and whether the keyboard is in the side panel. */
export interface WindowAt {
  readonly settings:
    | {
        readonly view: SettingsView;
        /** The page of the page's own that stands, as Workspace's GitHub. */
        readonly sub?: SettingsSubPage | undefined;
        readonly workspace: Workspace | undefined;
        /** Whether its page list stands rather than the page, which only a narrow room draws apart. */
        readonly listed?: boolean;
      }
    | undefined;
  readonly sidePanelFocused: boolean;
  /** The routed place the router stands on, which offers its own links (`places/routed-places.ts`); none while the window's state says where it stands. */
  readonly place?: RoutedPlace | undefined;
  /** The Admin view the router stands on, while Admin stands. */
  readonly admin?: AdminView | undefined;
  /** Whether the links asked for are the place the window's state says, under whatever routed place stands, as a routed place is left for it. */
  readonly underRouted?: boolean;
  /** Whether the room is narrow, showing one pane at a time. */
  readonly narrow?: boolean;
  /** The task the Inbox is narrowed to. */
  readonly inboxTask?: string | undefined;
}

/** A workspace as a link names it: its slug, or its id before its slug is read; empty where neither is known. */
export function slugOf(workspaces: readonly Workspace[], workspaceId: string | undefined): string {
  const home = workspaces.find((each) => each.id === workspaceId);

  return home?.slug ?? workspaceId ?? "";
}

/**
 * The place a tab of the side panel shows, on the task that holds the
 * panel; none for a tab whose thing has no link of its own:
 * a file's, the Inbox, the comments, a terminal, the plan's of old,
 * whose task is the column's Overview and linked as the task, a pull
 * request's, whose page on GitHub names it, and a worker of the app's own,
 * which is drawn nowhere a link opens. Note that a worker's tab is the
 * agent's, so it is linked by the agent alone, on a task's panel as on the
 * agent's page.
 */
export function panelTabPlace(
  holder: PagePlace,
  tab: SidePanelTab | undefined,
): LinkDestination | undefined {
  return tab === undefined ? undefined : stripTabLink(tab, holder);
}

/** What a side panel tab's link is called, by the kind of place it names; none for a kind no tab of the panel shows. */
function panelThing(place: LinkDestination): LinkThing | undefined {
  switch (place.kind) {
    case LINK_DESTINATION.PAGE:
      return LINK_THING.PAGE;
    case LINK_DESTINATION.WORKER:
      return LINK_THING.WORKER;
    default:
      return undefined;
  }
}

/** An Inbox item's place, by its id alone, whose agent, task, and workspace its reader asks the service for, as every Copy link of an item writes it. */
export function inboxItemPlace(chosen: InboxChoice): LinkDestination {
  return { kind: LINK_DESTINATION.INBOX_ITEM, itemId: chosen.itemId };
}

/** The links of the task drawn: its version chosen, its tabs', and its own, the most specific first. */
function taskLinks(tasks: TasksControl, at: WindowAt): readonly LinkAtHand[] {
  const { region } = tasks;

  if (region.kind !== TASK_REGION.READY) return [];
  const { task: drawn } = region;
  const workspace = slugOf(tasks.workspaces, drawn.workspaceId);
  // Note that the task's links name it by its number, where it has one, as every link to it is written.
  const taskId = taskLinkStep(drawn);

  const task: LinkAtHand = {
    link: { workspace, place: { kind: LINK_DESTINATION.TASK, taskId } },
    thing: LINK_THING.TASK,
    name: drawn.name,
  };

  // Note that the column's Overview is the task itself, so it adds no link past the task's.
  const shown = tasks.mainTabs.tab;

  const agentId =
    shown !== undefined && !Predicate.isString(shown) && shown.kind === STRIP_TAB_KIND.AGENT
      ? shown.agent
      : undefined;

  const agent: LinkAtHand | undefined =
    agentId === undefined
      ? undefined
      : {
          link: { workspace, place: { kind: LINK_DESTINATION.AGENT, agentId } },
          thing: LINK_THING.AGENT,
          name: tasks.agents.rowNow(agentId)?.title ?? undefined,
        };

  const tabPlace = tasks.sidePanel.open
    ? panelTabPlace({ taskId: drawn.id }, tasks.sidePanel.tab)
    : undefined;

  const held = tabPlace === undefined ? undefined : withTaskId(tabPlace, taskId);
  const thing = held === undefined ? undefined : panelThing(held);

  const panel: LinkAtHand | undefined =
    held === undefined || thing === undefined
      ? undefined
      : { link: { workspace, place: held }, thing };

  // A panel filling the window hides the work column, so its tab is at hand whatever holds the keyboard.
  const panelFirst = at.sidePanelFocused || tasks.sidePanel.fullScreen;

  // A narrow room's panel is a step of its own, which its tab's link names where it has one.
  if (at.narrow === true && panel !== undefined) {
    return [{ ...panel, step: true }, agent, task].filter(
      (each): each is LinkAtHand => each !== undefined,
    );
  }

  const standing: LinkAtHand = { ...task, step: true };
  const order = panelFirst ? [panel, agent, standing] : [agent, panel, standing];

  return order.filter((each): each is LinkAtHand => each !== undefined);
}

/** Every link the window can copy now, the most specific first; none for a place whose workspace is unknown. */
function linksAtHand(
  tasks: TasksControl,
  rows: TaskListRows,
  views: RoutedViews,
  at: WindowAt,
): readonly LinkAtHand[] {
  return placesAtHand(tasks, rows, views, at).filter((each) => each.link.workspace !== "");
}

/** The links of what is open or focused, the most specific first, each under the workspace it is in, empty where that is unknown: a routed place's by its declaration, over the links of the place the window's state says. */
function placesAtHand(
  tasks: TasksControl,
  rows: TaskListRows,
  views: RoutedViews,
  at: WindowAt,
): readonly LinkAtHand[] {
  const listed = slugOf(tasks.workspaces, tasks.workspace?.id);
  const under = () => stateLinks(tasks, at);

  if (at.place === undefined || at.underRouted === true) return under();

  return at.place.links({ tasks, rows, views, at, listed, under });
}

/** The link of an agent's own address, which opens it on its task, under the workspace listed. */
export function agentPageLinks(listed: string, agentId: string): readonly LinkAtHand[] {
  return [
    {
      link: { workspace: listed, place: { kind: LINK_DESTINATION.AGENT, agentId } },
      thing: LINK_THING.AGENT,
      step: true,
    },
  ];
}

/** The links of the place the window's state says, the task bound for; none while none is, as a link's task waits on its open, Home being the router's (`ROUTED_PLACE.HOME`). */
function stateLinks(tasks: TasksControl, at: WindowAt): readonly LinkAtHand[] {
  return tasks.boundFor === undefined ? [] : taskLinks(tasks, at);
}

/**
 * The links at hand, the most specific first, as the keyboard stood in or
 * out of the side panel, and the copy of one, as the command palette offers
 * them; the link of the step the window stands on, which its history writes
 * as that step's address.
 */
export interface CopyLink {
  readonly linksAt: (sidePanelFocused: boolean) => readonly LinkAtHand[];
  readonly standing: ReadLink | undefined;
  /** The link of the place the window's state says, the step a routed place is left for. */
  readonly placed: ReadLink | undefined;
  readonly copy: (held: LinkAtHand) => void;
}

/** Whether `element` is in the side panel, which makes its tab the thing at hand while the keyboard is there. */
export function inSidePanel(element: Element | null): boolean {
  return element?.closest(SIDE_PANEL_SELECTOR) != null;
}

/**
 * The window's Copy link: ⇧⌘C, offered while anything has a link and the
 * window is `enabled`, copying the first link at hand as the keyboard
 * stands at the press, and saying "Link copied"; and the links at hand,
 * with their copy, for the command palette to offer each. The first link
 * as the keyboard stands outside the side panel and in it is held for the
 * menus, whose Copy link prints the chord where it copies the same.
 */
export function useCopyLink(
  tasks: TasksControl,
  settings: WindowAt["settings"],
  enabled: boolean,
  room: ShellRoom = SHELL_ROOM.WIDE,
  admin: AdminView | undefined = undefined,
  place: RoutedPlace | undefined = undefined,
): CopyLink {
  const copyWords = useCopyToast();

  const copy = (held: LinkAtHand) =>
    copyWords(linkOf(held.link.place, held.link.workspace), LINK_COPY.COPIED);

  const views = useRoutedViews();
  const rows = useTaskListRows();
  const inboxTask = views.inbox.narrowed;

  const linksAt = (sidePanelFocused: boolean) =>
    linksAtHand(tasks, rows, views, {
      settings,
      place,
      admin,
      sidePanelFocused,
      narrow: room === SHELL_ROOM.NARROW,
      inboxTask,
    });

  useAppCommand(
    APP_COMMAND.COPY_LINK,
    enabled && linksAt(false).length > 0
      ? () => {
          const first = linksAt(inSidePanel(document.activeElement))[0];

          if (first !== undefined) copy(first);
        }
      : undefined,
  );

  const firstLink = (sidePanelFocused: boolean): string | undefined => {
    const first = enabled ? linksAt(sidePanelFocused)[0] : undefined;

    return first === undefined ? undefined : linkOf(first.link.place, first.link.workspace);
  };

  useHoldChordLinks(firstLink(false), firstLink(true));
  const standing = linksAt(false).find((each) => each.step === true)?.link;

  // Note that the task drawn names no step while another is bound for, as the one before a pressed task stands until that
  // task opens, because the history would write the step of the task bound for at the address of the one it leaves.
  const drawn = tasks.region.kind === TASK_REGION.READY ? tasks.region.task.id : undefined;

  const placed =
    tasks.boundFor !== undefined && drawn !== tasks.boundFor
      ? undefined
      : linksAtHand(tasks, rows, views, {
          settings: undefined,
          underRouted: true,
          sidePanelFocused: false,
          narrow: room === SHELL_ROOM.NARROW,
          inboxTask,
        }).find((each) => each.step === true)?.link;

  return { linksAt, standing, placed, copy };
}
