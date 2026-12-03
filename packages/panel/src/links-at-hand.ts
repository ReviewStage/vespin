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

const SIDE_PANEL_SELECTOR = ".side-panel";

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

export interface LinkAtHand {
  readonly link: ReadLink;
  readonly thing: LinkThing;
  readonly name?: string | undefined;
  readonly step?: boolean;
}

export interface WindowAt {
  readonly settings:
    | {
        readonly view: SettingsView;
        readonly sub?: SettingsSubPage | undefined;
        readonly workspace: Workspace | undefined;
        readonly listed?: boolean;
      }
    | undefined;
  readonly sidePanelFocused: boolean;
  readonly place?: RoutedPlace | undefined;
  readonly admin?: AdminView | undefined;
  readonly underRouted?: boolean;
  readonly narrow?: boolean;
  readonly inboxTask?: string | undefined;
}

export function slugOf(workspaces: readonly Workspace[], workspaceId: string | undefined): string {
  const home = workspaces.find((each) => each.id === workspaceId);

  return home?.slug ?? workspaceId ?? "";
}

export function panelTabPlace(
  holder: PagePlace,
  tab: SidePanelTab | undefined,
): LinkDestination | undefined {
  return tab === undefined ? undefined : stripTabLink(tab, holder);
}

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

export function inboxItemPlace(chosen: InboxChoice): LinkDestination {
  return { kind: LINK_DESTINATION.INBOX_ITEM, itemId: chosen.itemId };
}

function taskLinks(tasks: TasksControl, at: WindowAt): readonly LinkAtHand[] {
  const { region } = tasks;

  if (region.kind !== TASK_REGION.READY) return [];
  const { task: drawn } = region;
  const workspace = slugOf(tasks.workspaces, drawn.workspaceId);
  const taskId = taskLinkStep(drawn);

  const task: LinkAtHand = {
    link: { workspace, place: { kind: LINK_DESTINATION.TASK, taskId } },
    thing: LINK_THING.TASK,
    name: drawn.name,
  };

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

  const panelFirst = at.sidePanelFocused || tasks.sidePanel.fullScreen;

  if (at.narrow === true && panel !== undefined) {
    return [{ ...panel, step: true }, agent, task].filter(
      (each): each is LinkAtHand => each !== undefined,
    );
  }

  const standing: LinkAtHand = { ...task, step: true };
  const order = panelFirst ? [panel, agent, standing] : [agent, panel, standing];

  return order.filter((each): each is LinkAtHand => each !== undefined);
}

function linksAtHand(
  tasks: TasksControl,
  rows: TaskListRows,
  views: RoutedViews,
  at: WindowAt,
): readonly LinkAtHand[] {
  return placesAtHand(tasks, rows, views, at).filter((each) => each.link.workspace !== "");
}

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

export function agentPageLinks(listed: string, agentId: string): readonly LinkAtHand[] {
  return [
    {
      link: { workspace: listed, place: { kind: LINK_DESTINATION.AGENT, agentId } },
      thing: LINK_THING.AGENT,
      step: true,
    },
  ];
}

function stateLinks(tasks: TasksControl, at: WindowAt): readonly LinkAtHand[] {
  return tasks.boundFor === undefined ? [] : taskLinks(tasks, at);
}

export interface CopyLink {
  readonly linksAt: (sidePanelFocused: boolean) => readonly LinkAtHand[];
  readonly standing: ReadLink | undefined;
  readonly placed: ReadLink | undefined;
  readonly copy: (held: LinkAtHand) => void;
}

export function inSidePanel(element: Element | null): boolean {
  return element?.closest(SIDE_PANEL_SELECTOR) != null;
}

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
