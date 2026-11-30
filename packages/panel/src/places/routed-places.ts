/**
 * routed-places.ts -- each place the router alone says the window stands on, declared once: its routes, its gate, and every answer the window asks of it.
 *
 * A routed place's route draws it and its own history moves it
 * (`panel-router.tsx`), but the window asks more of it than the router
 * does: whether Back and Forward may reach it, whether it stands over the
 * plan's place, what its step is called, which links Copy link offers on it,
 * which of its panes a narrow room steps back from and what it stands in its
 * place, and which product surface it counts as opened. Each of those is an answer of its declaration here, so a place
 * moved onto the router joins with its route and one declaration, and a
 * declaration missing an answer does not build.
 *
 * Only one place stands at a time, because exactly one leaf route matches
 * an address, so the place standing is read from the router's matches
 * (`useWindowPlace`) and never cleared by another place's door. A place
 * sharing its route with a place the window's state says claims only the
 * addresses its route's gate finds for it, as a workspace not there for
 * the reader claims Home's route under that workspace's address, so the
 * place standing is read with the reader's access.
 */

import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { LINK_DESTINATION, type LinkDestination, taskLinkStep } from "@repo/features/link-grammar";
import { TASK_REGION } from "@repo/features/tasks-model";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { SETTINGS_PAGE_TITLE } from "@repo/settings/settings-views";
import type { StripTab } from "@repo/ui/tab-strip-model";
import { type HistoryLocation, type RouterHistory, useRouter } from "@tanstack/react-router";
import { useMemo, useSyncExternalStore } from "react";
import { adminLinkFields, adminViewWords } from "../admin/routing.js";
import {
  ADMIN_WORDS,
  AUTOMATION_RUNS_WORDS,
  AUTOMATIONS_WORDS,
  HOME_WORDS,
  INBOX_WORDS,
  MERGE_QUEUE_WORDS,
  NAMED_STEP,
  type NamedStep,
  NEW_AUTOMATION_WORDS,
  SETTINGS_WORDS,
  type StepTitleTasks,
  taskName,
  VERSION_HISTORY_WORDS,
} from "../history-titles.js";
// oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
import { type InboxAt, listedInboxChoice } from "../inbox-route.js";
import {
  agentPageLinks,
  inboxItemPlace,
  LINK_THING,
  type LinkAtHand,
  type LinkThing,
  slugOf,
  type WindowAt,
  // oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
} from "../links-at-hand.js";
import {
  adminRouteStands,
  inboxRouteStands,
  mergeQueueRouteStands,
  type RouteAccess,
  settingsPageRouteStands,
  settingsSubRouteStands,
  useRouteAccess,
  versionHistoryRouteStands,
  workspaceRouteStands,
} from "../route-gates.js";
import type { TaskListRows } from "../task-list-collections.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import { stripTabSurface } from "../tasks/strip-tab-kinds.js";
import { MAIN_TAB } from "../tasks/task-tab-model.js";
import type { MainTab } from "../tasks/use-main-tabs.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import type { InboxChoice, TasksControl } from "../tasks/use-tasks-tab.js";
import type { OpenSurface } from "../use-surface-open.js";
import type { RoutedViews } from "../workspace-routes.js";
import type { PanelRouteId } from "./link-places.js";
import { PLACE_BINDING, type PlaceBinding } from "./place-binding.js";
import { type PlaceParams, placeParamsOf } from "./place-params.js";
import { openPanelTab, type TaskStep } from "./task-step.js";
import type { StepTitle } from "./window-steps.js";

/**
 * Which of a place's panes a room stands over another as a step of its own,
 * whose way back steps back to what it stands over (`narrow-backs.ts`): a
 * page over its list in a narrow room alone, as a Settings page, a version,
 * or an automation's runs over its setup; an item over its list in every
 * room, as an Inbox item, whose address is its own; or the side panel over
 * the page it is opened on, which a narrow room alone holds as a pane.
 */
export const NARROW_BACK = {
  NARROW_ROOM: "narrow-room",
  EVERY_ROOM: "every-room",
  PANE: "pane",
} as const;

type NarrowBack = (typeof NARROW_BACK)[keyof typeof NARROW_BACK];

/** What a place a narrow room stands another in the place of opens it with: the listed workspace's address step, the Inbox's door, which stands it in the step's place where told to, and whether the account keeps an Inbox for it to open. */
interface NarrowInsteadDoors {
  readonly workspace: string;
  readonly openInbox: (at: InboxAt, replace?: boolean) => void;
  readonly inbox: boolean;
}

/** A route of the panel's tree, by its id. */

/** What a declaration reads to name a step later: the task a version history's address names, the task an Inbox item is of, by the item's id, and what a task's step holds. */
interface PlaceNaming {
  readonly historyTask: string | undefined;
  readonly itemTask: (itemId: string) => string | undefined;
  readonly taskStep: TaskStep | undefined;
}

/** What the window reads to say whether a step of a routed place is still there: the task a version history's address names, what a task's step holds, whether a task or an automation still is, whether a task's column still holds the tab its step showed, and whether a workspace's address step names the workspace listed. */
export interface PlaceThere {
  readonly historyTask: string | undefined;
  readonly taskStep: TaskStep | undefined;
  readonly taskStands: (taskId: string) => boolean;
  /** Whether `column` still stands on the strip of `taskId`'s column, as far as the window last saw it; a task not seen since, or no tab, stands. */
  readonly columnStands: (taskId: string, column: StripTab | undefined) => boolean;
  readonly automationStands: (automationId: string) => boolean;
  /** Whether the task list carries `agentId` on no task, whose page is its own place. */
  readonly agentOnNoTask: (agentId: string) => boolean;
  readonly listed: (workspace: string) => boolean;
}

/** What a declaration reads to count the surfaces a place shows: the task a version history's address names, what a task's step holds, and whether the task's column is known yet. */
interface PlaceShown {
  readonly historyTask: string | undefined;
  readonly taskStep: TaskStep | undefined;
  readonly columnKnown: boolean;
}

/** What a declaration reads to offer its links: the Tasks tab, the Board, a person's page, and the Automations pages as their routes stand them, where the window stands, the workspace listed's address step, and the links of the place the window's state says under it. */
interface PlaceLinks {
  readonly tasks: TasksControl;
  /** The task list's rows read by id, as the collections hold them. */
  readonly rows: TaskListRows;
  /** The Board, a person's page, and the Automations pages as their routes stand them. */
  readonly views: RoutedViews;
  readonly at: WindowAt;
  readonly listed: string;
  readonly under: () => readonly LinkAtHand[];
}

/**
 * Everything the window asks of a routed place. Each answer is required,
 * so a declaration missing one does not build; `under` is the answer of the
 * place the window's state says, which a place that stands over it names
 * itself by while its own view has not yet caught up with the router.
 */
export interface PlaceDeclaration {
  /** The routes it stands on, by id, under whichever parent each stands. */
  readonly routes: readonly PanelRouteId[];
  /** Whether an address its routes match is this place, by its params and the reader's access: every one of them but where it shares a route with a place the window's state says. */
  readonly claims: (params: PlaceParams, access: RouteAccess) => boolean;
  /** Whether the window may stand on it with these params: the one predicate its routes' `beforeLoad` and Back and Forward's `reachable` both ask. */
  readonly gate: (params: PlaceParams, access: RouteAccess) => boolean;
  /** Whether what a step of it names is still there, so Back and Forward may go to it: a step naming a task or an automation deleted since is passed over. */
  readonly stillThere: (params: PlaceParams, search: URLSearchParams, there: PlaceThere) => boolean;
  /** What it holds of the task the host binds while it stands (`PLACE_BINDING`). */
  readonly binding: PlaceBinding;
  /** Whether it stands over the plan's place beside the sidebar, the window's state staying as it was under it, its workspace its address's. */
  readonly overThePlan: boolean;
  /**
   * Whether it stands in the task's own place, as the Inbox does, so a door
   * opening a task, or starting one, stands the task's place in its stead; a
   * place standing beside it, as the Board, keeps standing, the task opening
   * under it, and Home and the task's own place are the task's place already.
   */
  readonly inTaskPlace: boolean;
  /** Whether Back and Forward pass over a step of it once another workspace is listed than the one its address names, as a place over the plan that the listed workspace's work fills. */
  readonly listedOnly: boolean;
  /** What its step is called as the window stands on it. */
  readonly title: (
    tasks: StepTitleTasks,
    under: () => StepTitle | undefined,
    views: RoutedViews,
  ) => StepTitle | undefined;
  /** What a step of it listed later is named again by, by the ids its address names; none where its kept name stands. */
  readonly named: (
    params: PlaceParams,
    search: URLSearchParams,
    naming: PlaceNaming,
  ) => NamedStep | undefined;
  /** The links Copy link offers on it, the most specific first, one of them the step's own. */
  readonly links: (held: PlaceLinks) => readonly LinkAtHand[];
  /** Which of its panes stands over another as a step of its own, and in which rooms, which its way back steps back from (`narrow-backs.ts`); none where none does. */
  readonly narrowBack: NarrowBack | undefined;
  /** What a narrow room stands in its place where the window would stand on it, the doors it opens with handed over; none where it stands there as in any room. */
  readonly narrowInstead: ((doors: NarrowInsteadDoors) => void) | undefined;
  /** The product surfaces it counts as opened, a version history by the task its address names, a task by what its step holds. */
  readonly surfaces: (params: PlaceParams, shown: PlaceShown) => readonly OpenSurface[];
  /** The draft its step edits, by the id its address names, which every step of it naming that id shares, so a move between them leaves no page and asks nothing (`place-leave.ts`); none where each step is a page of its own. */
  readonly draft: (params: PlaceParams) => string | undefined;
}

/** A place a workspace's address step names stands only where that workspace is one of the reader's. */
function workspaceGate(params: PlaceParams, access: RouteAccess): boolean {
  return params.workspace === undefined || workspaceRouteStands(params.workspace, access);
}

/** A place each of whose steps is a page of its own. */
/** The task an Inbox choice stands on, where the workspace listed lists it, as `listedInboxChoice` keeps a choice, read by its id; none for one named by its id alone. */
function listedChoiceTask(
  chosen: InboxChoice | undefined,
  tasks: StepTitleTasks,
): string | undefined {
  if (chosen === undefined || !("taskId" in chosen)) return undefined;
  const listedId = tasks.workspace?.id;

  if (listedId === undefined) return chosen.taskId;

  return tasks.rows.task(chosen.taskId)?.workspaceId === listedId ? chosen.taskId : undefined;
}

/** What an Automations page's step says under its name: the runs tab's word, a new automation's, or the automation's own name once read; nothing for the list. */
function automationsDetail(place: AutomationsPlace, views: RoutedViews): string | undefined {
  switch (place.kind) {
    case AUTOMATIONS_PAGE.RUNS:
      return AUTOMATION_RUNS_WORDS;
    case AUTOMATIONS_PAGE.NEW:
      return NEW_AUTOMATION_WORDS;
    case AUTOMATIONS_PAGE.EDIT:
      return views.automationName;
    default:
      return undefined;
  }
}

/** What an Automations page's step is called: the pages' name, over what `automationsDetail` says of the page standing. */
function automationsTitle(place: AutomationsPlace, views: RoutedViews): StepTitle {
  const detail = automationsDetail(place, views);

  return detail === undefined ? { label: AUTOMATIONS_WORDS } : { label: AUTOMATIONS_WORDS, detail };
}

function noDraft(): undefined {
  return undefined;
}

/** A place that is every address its routes match. */
function everyAddress(): boolean {
  return true;
}

/** A link that names the step the window stands on. */
function stepLink(place: LinkDestination, thing: LinkThing, workspace: string): LinkAtHand {
  return { link: { workspace, place }, thing, step: true };
}

/** A link of something open within the step the window stands on. */
function withinLink(place: LinkDestination, thing: LinkThing, workspace: string): LinkAtHand {
  return { link: { workspace, place }, thing };
}

/** A version history's links: the version chosen, as the step, then its task; the task alone as the step while no version is chosen or a narrow room's list stands alone. */
function versionLinks({ tasks, at }: PlaceLinks): readonly LinkAtHand[] {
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

  const revision = tasks.history.selected;
  // A narrow room's version list stands alone, and has no link of its own, so it is the task's step.
  const listedAlone = at.narrow === true && tasks.history.listed;

  if (revision === undefined || listedAlone) return [{ ...task, step: true }];

  return [
    stepLink({ kind: LINK_DESTINATION.VERSION, taskId, revision }, LINK_THING.VERSION, workspace),
    task,
  ];
}

/** The surface a tab of a task's column or side panel shows, which a task's own fixed tabs name by the task; `side` marks one of the side panel's, which stands beside the column's of the same kind. */
export function tabSurface(
  taskId: string,
  tab: SidePanelTab | MainTab,
  side: boolean,
): OpenSurface {
  return { ...stripTabSurface(tab, taskId), side };
}

/**
 * The surfaces a task's step shows, as the window counts them opened: each
 * pane drawn on screen shows one. Its column and its side panel each show
 * one, the column's held back while the task's agents are unread
 * (`columnKnown`), since the plan it would name may be an agent's tab still
 * on its way, and a narrow room's side panel, open, covers the column whole.
 */
function taskSurfaces(step: TaskStep | undefined, columnKnown: boolean): readonly OpenSurface[] {
  if (step === undefined) return [];
  const side = step.side ?? openPanelTab(step.panel);
  const sideSurface = side === undefined ? [] : [tabSurface(step.taskId, side, true)];

  if (step.panel?.open === true) return sideSurface;

  const column = columnKnown
    ? [tabSurface(step.taskId, step.column ?? MAIN_TAB.OVERVIEW, false)]
    : [];

  return [...column, ...sideSurface];
}

/**
 * Every routed place's declaration. A place moved onto the router is a new
 * entry here beside its route; whatever the window asks of it is answered
 * here, so `satisfies` refuses an entry missing an answer.
 */
export const ROUTED_PLACE = {
  SETTINGS: {
    routes: ["/$workspace/settings", "/app/settings"],
    claims: everyAddress,
    gate: (params, access) =>
      params.page === undefined ||
      (settingsPageRouteStands(params.page, access, params.workspace) &&
        (params.sub === undefined || settingsSubRouteStands(params.page, params.sub))),
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: false,
    inTaskPlace: false,
    listedOnly: false,
    // A page is named under Settings, so its pages' steps read apart; its page list by Settings alone.
    title: (_tasks, _under, views) =>
      views.settings === undefined
        ? { label: SETTINGS_WORDS }
        : { label: SETTINGS_WORDS, detail: SETTINGS_PAGE_TITLE[views.settings] },
    named: () => undefined,
    links: ({ tasks, at, listed, under }) => {
      if (at.settings === undefined) return under();
      const { view, sub, workspace } = at.settings;
      const slug = workspace === undefined ? listed : slugOf(tasks.workspaces, workspace.id);

      // A narrow room's page list stands alone, so its link names no page.
      const place: LinkDestination =
        at.narrow === true && at.settings.listed === true
          ? { kind: LINK_DESTINATION.SETTINGS }
          : sub === undefined
            ? { kind: LINK_DESTINATION.SETTINGS, page: view }
            : { kind: LINK_DESTINATION.SETTINGS, page: view, sub };

      return [stepLink(place, LINK_THING.SETTINGS, slug)];
    },
    narrowBack: NARROW_BACK.NARROW_ROOM,
    narrowInstead: undefined,
    surfaces: () => [{ surface: PRODUCT_SURFACE.SETTINGS }],
    draft: noDraft,
  },
  ADMIN: {
    routes: ["/places/$workspace/admin"],
    claims: everyAddress,
    gate: (_params, access) => adminRouteStands(access),
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: false,
    inTaskPlace: false,
    listedOnly: false,
    // A view is named under Admin, so its sections' and pages' steps read apart.
    title: (_tasks, under, views) =>
      views.admin === undefined
        ? under()
        : { label: ADMIN_WORDS, detail: adminViewWords(views.admin) },
    named: () => undefined,
    // Its workspace is only the one listed, since the place reads every workspace's accounts.
    links: ({ at, listed, under }) => {
      if (at.admin === undefined) return under();
      const root = { kind: LINK_DESTINATION.ADMIN } as const;
      const fields = adminLinkFields(at.admin);

      if (Object.keys(fields).length === 0) return [stepLink(root, LINK_THING.ADMIN, listed)];

      return [
        stepLink({ ...root, ...fields }, LINK_THING.ADMIN_PAGE, listed),
        withinLink(root, LINK_THING.ADMIN, listed),
      ];
    },
    narrowBack: undefined,
    narrowInstead: undefined,
    surfaces: () => [{ surface: PRODUCT_SURFACE.ADMIN }],
    draft: noDraft,
  },
  BOARD: {
    routes: ["/places/$workspace/tasks"],
    claims: everyAddress,
    gate: workspaceGate,
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: false,
    listedOnly: true,
    title: (_tasks, under, views) => (views.board ? { label: "Tasks" } : under()),
    named: () => undefined,
    links: ({ views, listed, under }) =>
      views.board
        ? [stepLink({ kind: LINK_DESTINATION.BOARD }, LINK_THING.BOARD, listed)]
        : under(),
    narrowBack: undefined,
    narrowInstead: undefined,
    surfaces: () => [{ surface: PRODUCT_SURFACE.BOARD }],
    draft: noDraft,
  },
  PERSON: {
    routes: ["/places/$workspace/person/$userId"],
    claims: everyAddress,
    gate: workspaceGate,
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: false,
    listedOnly: true,
    title: (_tasks, under, views) =>
      views.person.userId === undefined ? under() : { label: views.person.name ?? "Profile" },
    // A person's step is listed by the name they go by now.
    named: (params) =>
      params.userId === undefined ? undefined : { kind: NAMED_STEP.PERSON, userId: params.userId },
    // A person's page is theirs in the workspace it opened in, which their link names.
    links: ({ tasks, views, listed, under }) => {
      const { userId, workspace } = views.person;

      if (userId === undefined) return under();

      const home =
        workspace === undefined ? undefined : workspaceOfSlug(tasks.workspaces, workspace);

      return [
        stepLink(
          { kind: LINK_DESTINATION.PERSON, userId },
          LINK_THING.PERSON,
          home === undefined ? listed : (home.slug ?? home.id),
        ),
      ];
    },
    narrowBack: undefined,
    narrowInstead: undefined,
    surfaces: (params) => [{ surface: PRODUCT_SURFACE.PERSON, of: params.userId }],
    draft: noDraft,
  },
  AUTOMATIONS: {
    routes: ["/places/$workspace/automation-pages"],
    claims: everyAddress,
    gate: workspaceGate,
    // An automation's page stands no more once it is deleted.
    stillThere: (params, _search, there) =>
      params.automationId === undefined || there.automationStands(params.automationId),
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: false,
    listedOnly: true,
    title: (_tasks, under, views) =>
      views.automations === undefined ? under() : automationsTitle(views.automations, views),
    named: () => undefined,
    links: ({ views, listed, under }) => {
      const place = views.automations;

      if (place === undefined) return under();
      const list: LinkDestination = { kind: LINK_DESTINATION.AUTOMATIONS };

      if (place.kind === AUTOMATIONS_PAGE.EDIT) {
        const automation: LinkDestination = {
          kind: LINK_DESTINATION.AUTOMATION,
          automationId: place.automationId,
        };

        return [
          stepLink(automation, LINK_THING.AUTOMATION, listed),
          withinLink(list, LINK_THING.AUTOMATIONS, listed),
        ];
      }

      // A new automation's page is a step with no link of its own, so it offers the list it is in.
      if (place.kind === AUTOMATIONS_PAGE.NEW) {
        return [withinLink(list, LINK_THING.AUTOMATIONS, listed)];
      }

      return [stepLink(list, LINK_THING.AUTOMATIONS, listed)];
    },
    narrowBack: NARROW_BACK.NARROW_ROOM,
    narrowInstead: undefined,
    surfaces: () => [{ surface: PRODUCT_SURFACE.AUTOMATIONS }],
    // An automation's setup, its runs, and a run share its editor and what is written in it.
    draft: (params) => params.automationId,
  },
  MERGE_QUEUE: {
    routes: ["/places/$workspace/merge-queue"],
    claims: everyAddress,
    // Note that it stands only while the account's Merge queue experiment is on, so Back and Forward pass over it once it is off.
    gate: (params, access) =>
      params.workspace === undefined || mergeQueueRouteStands(params.workspace, access),
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: false,
    listedOnly: true,
    title: (_tasks, under, views) => (views.mergeQueue ? { label: MERGE_QUEUE_WORDS } : under()),
    named: () => undefined,
    // Note that no link names it while it stands behind an experiment, so the tab keeps the address it was opened at.
    links: () => [],
    narrowBack: undefined,
    narrowInstead: undefined,
    surfaces: () => [{ surface: PRODUCT_SURFACE.MERGE_QUEUE }],
    draft: noDraft,
  },
  VERSION_HISTORY: {
    routes: ["/version-history"],
    claims: everyAddress,
    gate: (params, access) =>
      params.workspace === undefined || versionHistoryRouteStands(access, params.workspace),
    // Note that a version history is passed over once its task is deleted, as the task's own step is.
    stillThere: (_params, _search, there) =>
      there.historyTask === undefined || there.taskStands(there.historyTask),
    binding: PLACE_BINDING.KEPT,
    overThePlan: false,
    inTaskPlace: true,
    listedOnly: false,
    // Note that a history whose task is not yet bound for is named as the place under it, as it stands until its task opens.
    title: (tasks, under) => {
      if (tasks.boundFor === undefined) return under();
      const name = taskName(tasks, tasks.boundFor);

      return name === undefined ? undefined : { label: name, detail: VERSION_HISTORY_WORDS };
    },
    // A version history's step is listed by its task's name now.
    named: (_params, _search, { historyTask }) =>
      historyTask === undefined
        ? undefined
        : { kind: NAMED_STEP.VERSION_HISTORY, taskId: historyTask },
    // Note that a history whose task is not yet bound for offers the place under it, as it stands until its task opens.
    links: (held) => (held.tasks.boundFor === undefined ? held.under() : versionLinks(held)),
    narrowBack: NARROW_BACK.NARROW_ROOM,
    narrowInstead: undefined,
    surfaces: (_params, { historyTask }) =>
      historyTask === undefined
        ? []
        : [{ surface: PRODUCT_SURFACE.VERSION_HISTORY, of: historyTask }],
    // A version history is one however its versions are chosen.
    draft: (params) => params.taskId,
  },
  AGENT: {
    // Note that only the page's own address is its place: a worker's, its Changes', or a message's beneath it is a task's tab's, as the window's state says.
    routes: ["/places/$workspace/agent/$agentId/"],
    claims: everyAddress,
    // Note that its route draws the page under any address, as it always has, so this gate is Back and Forward's alone.
    gate: workspaceGate,
    // Note that the page opens an agent on a task on its task (`desktop-agent-page.tsx`), so Back and Forward pass over its step to the task's; an agent on no task is drawn there, so its step stands.
    stillThere: (params, _search, there) =>
      params.agentId !== undefined && there.agentOnNoTask(params.agentId),
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: true,
    // Note that an agent's page is reached under whichever workspace it opened in, as it always was.
    listedOnly: false,
    title: (tasks, under) => (tasks.agentView.agentId === undefined ? under() : { label: "Agent" }),
    named: () => undefined,
    links: ({ tasks, listed, under }) => {
      const { agentId } = tasks.agentView;

      return agentId === undefined ? under() : agentPageLinks(listed, agentId);
    },
    narrowBack: undefined,
    narrowInstead: undefined,
    surfaces: (params) => [{ surface: PRODUCT_SURFACE.AGENT, of: params.agentId }],
    draft: noDraft,
  },
  TASK: {
    // Note that every address under the task's own is its place too, an agent's tab or a page of its panel among them, as the step's link names what it shows.
    routes: ["/places/$workspace/task/$taskId"],
    claims: everyAddress,
    // Note that its route draws the task under any address, as it always has, so this gate is Back and Forward's alone.
    gate: everyAddress,
    // A task's step stands no more once its task is deleted, nor once the column's tab it showed is closed.
    stillThere: (_params, _search, { taskStep, taskStands, columnStands }) =>
      taskStep === undefined ||
      (taskStands(taskStep.taskId) && columnStands(taskStep.taskId, taskStep.column)),
    binding: PLACE_BINDING.TASK,
    overThePlan: false,
    inTaskPlace: false,
    listedOnly: false,
    // Note that the task's own place is the place the window's state says, the task bound for, so it is named and linked as that place.
    title: (_tasks, under) => under(),
    // A task's step is listed by its task's name now, with the tabs its panes showed.
    named: (_params, _search, { taskStep }) => {
      if (taskStep === undefined) return undefined;
      // A narrow room keeps the side panel's tab in its pane of its own, named as a wide room's side is.
      const side = taskStep.side ?? openPanelTab(taskStep.panel);

      return {
        kind: NAMED_STEP.TASK,
        taskId: taskStep.taskId,
        column: taskStep.column,
        side,
        threads: taskStep.threads !== undefined,
      };
    },
    links: ({ under }) => under(),
    narrowBack: NARROW_BACK.PANE,
    narrowInstead: undefined,
    surfaces: (_params, { taskStep, columnKnown }) => taskSurfaces(taskStep, columnKnown),
    draft: noDraft,
  },
  HOME: {
    // Note that it shares its workspace's route with the not-found place, which claims an address naming none of the reader's workspaces.
    routes: ["/places/$workspace/", "/places/app"],
    claims: workspaceGate,
    gate: workspaceGate,
    stillThere: () => true,
    binding: PLACE_BINDING.NONE,
    overThePlan: false,
    inTaskPlace: false,
    // Note that Back reaches Home under whichever workspace it stood in, and stands it under the one listed (`workspace-routes.ts`'s `useHomeRoute`).
    listedOnly: false,
    title: () => ({ label: HOME_WORDS }),
    named: () => undefined,
    links: ({ listed }) => [stepLink({ kind: LINK_DESTINATION.HOME }, LINK_THING.HOME, listed)],
    narrowBack: undefined,
    // A phone has no Home: wherever the window would stand on it, the Inbox's list takes its step in place (`mobile-bar.tsx`), so Back never lands on a Home that would only leave again.
    // Note that an account keeping no Inbox stands on Home instead, since the Inbox's route would only send it back.
    narrowInstead: ({ workspace, openInbox, inbox }) => {
      if (inbox) openInbox({ workspace, narrowed: undefined }, true);
    },
    surfaces: () => [{ surface: PRODUCT_SURFACE.HOME }],
    draft: noDraft,
  },
  UNKNOWN_WORKSPACE: {
    // Note that it shares Home's route, whose `beforeLoad` throws `notFound()` where it claims the address (`panel-router.tsx`).
    routes: ["/places/$workspace/"],
    claims: (params, access) =>
      params.workspace !== undefined && !workspaceRouteStands(params.workspace, access),
    // A workspace's address naming none of the reader's is no place of theirs to come back to, so Back and Forward pass over it.
    gate: () => false,
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: true,
    listedOnly: false,
    // Note that it is no step, so it has no name of its own.
    title: () => undefined,
    named: () => undefined,
    // It has no link of the reader's to offer, so the tab keeps the address it was opened at.
    links: () => [],
    narrowBack: undefined,
    narrowInstead: undefined,
    surfaces: () => [],
    draft: noDraft,
  },
  INBOX: {
    routes: ["/places/$workspace/inbox"],
    claims: everyAddress,
    // Note that it stands only while the account keeps an Inbox, so Back and Forward pass over it once it is off.
    gate: (params, access) =>
      params.workspace === undefined ? access.inbox : inboxRouteStands(params.workspace, access),
    // Note that an Inbox narrowed to a task is passed over once the task is deleted, as the task's own step is.
    stillThere: (params, search, there) => {
      const narrowed = params.taskId ?? search.get("task") ?? undefined;

      return narrowed === undefined || there.taskStands(narrowed);
    },
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: true,
    listedOnly: true,
    title: (tasks, under, views) => {
      if (!views.inbox.open) return under();
      const holder = listedChoiceTask(views.inbox.chosen, tasks);
      // An Inbox narrowed to a task is named by the task, every item it shows being that task's.
      const detail = taskName(tasks, holder) ?? taskName(tasks, views.inbox.narrowed);

      return { label: INBOX_WORDS, detail };
    },
    // An Inbox step is named by its chosen item's thread and task, else the task its list is narrowed to.
    named: (params, search, { itemTask }) => {
      const holder = params.itemId === undefined ? undefined : itemTask(params.itemId);
      const narrowed = params.taskId ?? search.get("task") ?? undefined;

      return { kind: NAMED_STEP.INBOX, taskId: holder ?? narrowed, itemId: params.itemId };
    },
    links: ({ tasks, rows, views, at, listed, under }) => {
      if (!views.inbox.open) return under();

      // An Inbox narrowed to a task is linked by it, so a copied link or a reload opens it narrowed again.
      const inboxPlace: LinkDestination =
        at.inboxTask === undefined
          ? { kind: LINK_DESTINATION.INBOX }
          : { kind: LINK_DESTINATION.INBOX, taskId: at.inboxTask };

      const inbox = stepLink(inboxPlace, LINK_THING.INBOX, listed);

      const chosen = listedInboxChoice(views.inbox.chosen, {
        workspace: tasks.workspace,
        task: rows.task,
      });

      if (chosen === undefined) return [inbox];
      const item = inboxItemPlace(chosen);

      // An item standing alone, in a narrow room or an Inbox showing one column by its own width, is a step of its own.
      if (at.narrow === true || tasks.inboxView.single === true) {
        return [
          stepLink(item, LINK_THING.INBOX_ITEM, listed),
          withinLink(inboxPlace, LINK_THING.INBOX, listed),
        ];
      }

      return [withinLink(item, LINK_THING.INBOX_ITEM, listed), inbox];
    },
    narrowBack: NARROW_BACK.EVERY_ROOM,
    narrowInstead: undefined,
    surfaces: () => [{ surface: PRODUCT_SURFACE.INBOX }],
    draft: noDraft,
  },
} as const satisfies { readonly [Name in string]: PlaceDeclaration };

export type RoutedPlace = (typeof ROUTED_PLACE)[keyof typeof ROUTED_PLACE];

const PLACES: readonly RoutedPlace[] = Object.values(ROUTED_PLACE);

/** What a place's gate reads of a match: its route and the params it was matched with. */
export interface RouteMatchSeen {
  readonly routeId: string;
  readonly params: PlaceParams;
}

/** The routed place `matches` stand on for a reader with `access`; none where they stand on a place the window's state says. */
export function routedPlaceOf(
  matches: readonly RouteMatchSeen[],
  access: RouteAccess,
): RoutedPlace | undefined {
  const params = placeParamsOf(matches);

  for (const match of matches) {
    const place = PLACES.find(
      (each) => each.routes.some((id) => id === match.routeId) && each.claims(params, access),
    );

    if (place !== undefined) return place;
  }

  return undefined;
}

/** The workspace an address step names, by its id, where it is one of the reader's under any of its steps; else the step itself. */
function workspaceAt(step: string | undefined, access: RouteAccess): string | undefined {
  return step === undefined ? undefined : (workspaceOfSlug(access.workspaces, step)?.id ?? step);
}

/**
 * Whether a move from what `from` names to what `to` names stays within one
 * draft: both on one routed place, under one workspace, whose declaration
 * names one draft for both. Note that the same id under another workspace is
 * another page, as the place standing turned under another workspace listed is,
 * while one workspace's id, slug, and former slugs are one workspace.
 */
export function sameDraftAt(
  from: readonly RouteMatchSeen[],
  to: readonly RouteMatchSeen[],
  access: RouteAccess,
): boolean {
  const place = routedPlaceOf(from, access);

  if (place === undefined || routedPlaceOf(to, access) !== place) return false;
  const was = placeParamsOf(from);
  const goes = placeParamsOf(to);

  if (workspaceAt(was.workspace, access) !== workspaceAt(goes.workspace, access)) return false;
  const draft = place.draft(was);

  return draft !== undefined && draft === place.draft(goes);
}

/**
 * The routed place a step at what `matches` name stands on: a task's own place
 * wherever the step holds a task's step, whatever address its link gave it, as
 * a narrow room's side panel names a Pull request tab by its agent alone; else
 * the routed place there, where one is.
 */
export function stepPlaceOf(
  matches: readonly RouteMatchSeen[],
  access: RouteAccess,
  taskStep: TaskStep | undefined,
): RoutedPlace | undefined {
  return taskStep === undefined ? routedPlaceOf(matches, access) : ROUTED_PLACE.TASK;
}

/**
 * Whether Back and Forward may go to a step at what `matches` name: a place
 * the window's state says always may; a routed place only where its gate
 * lets the window stand, what it names is still there, and, where the
 * place is the listed workspace's alone, the workspace its address names is
 * the one listed, as it was.
 */
export function routedStepStands(
  matches: readonly RouteMatchSeen[],
  search: URLSearchParams,
  access: RouteAccess,
  there: PlaceThere,
): boolean {
  const place = stepPlaceOf(matches, access, there.taskStep);

  if (place === undefined) return true;
  const params = placeParamsOf(matches);

  if (!place.gate(params, access) || !place.stillThere(params, search, there)) return false;

  return !place.listedOnly || params.workspace === undefined || there.listed(params.workspace);
}

/** A router as the window's readers of its address read it. */
type Router = ReturnType<typeof useRouter>;

/** The entry each router's history stood on as the readers of its address last read it. */
const entriesRead = new WeakMap<RouterHistory, HistoryLocation>();

/**
 * The entry the router's history stands on, as the readers of its address
 * read it: a step pushed or gone to is another entry, and so is a write in
 * place at another address. Note that a write in place at the same address,
 * as the window's own step saved into the entry standing
 * (`window-history.ts`), reads as the entry it wrote over, because a reader
 * drawn again for it would draw every page under it again for nothing, while
 * a link opened again, pushed at the same address, is a new entry, which a
 * page reads as opened again.
 */
function entryOf(history: RouterHistory): HistoryLocation {
  const now = history.location;
  const read = entriesRead.get(history);

  if (read?.href === now.href && read.state.__TSR_index === now.state.__TSR_index) return read;
  entriesRead.set(history, now);

  return now;
}

/** The path each route table last matched, and the routes it matched there (`matchesAt`). */
const matchedAt = new WeakMap<
  object,
  { readonly pathname: string; readonly matches: readonly RouteMatchSeen[] }
>();

/**
 * The routes `pathname` matches in `router`'s table, matched once while the
 * window stands on it. Note that the window's readers of where it stands are
 * many, the sidebar's and the root's route hooks among them, and each matched
 * the path itself as it was drawn, so a task's opening matched one address
 * over and over. What a path matches is the table's answer for that path
 * alone, so the last answer stands for every reader until the path moves,
 * Back's and Forward's moves among them, and a table replaced starts afresh.
 */
function matchesAt(router: Router, pathname: string): readonly RouteMatchSeen[] {
  const table: object = router.routeTree;
  const last = matchedAt.get(table);

  if (last?.pathname === pathname) return last.matches;
  const matches = router.matchRoutes(pathname);
  matchedAt.set(table, { pathname, matches });

  return matches;
}

/** The entry the router's history stands on, redrawn as it moves to another (`entryOf`). */
function useHistoryLocation(): HistoryLocation {
  const { history } = useRouter();

  return useSyncExternalStore(history.subscribe, () => entryOf(history));
}

/** Where the window stands by the router: the routed place there, where one is, the address, the route its address ends on, and the params and query its routes read. */
export interface WindowPlace {
  readonly place: RoutedPlace | undefined;
  readonly href: string;
  /** The id of the route the address ends on, the deepest it matches; none where it matches none. */
  readonly leaf: string | undefined;
  readonly params: PlaceParams;
  /** The keys its query carries, each the string it is, as the router reads them (`panel-router.tsx`). */
  readonly search: Readonly<Record<string, string>>;
}

/** Where the window stands at `href`, by the routes `matches` names of its path and the reader's `access`. */
function windowPlaceOf(
  matches: readonly RouteMatchSeen[],
  access: RouteAccess,
  href: string,
  search: string,
): WindowPlace {
  return {
    place: routedPlaceOf(matches, access),
    href,
    leaf: matches.at(-1)?.routeId,
    params: matches.at(-1)?.params ?? {},
    search: Object.fromEntries(new URLSearchParams(search)),
  };
}

/**
 * Where the window stands by the router, from the matches of the address
 * its history stands on. Note that it is read off the router's history
 * itself rather than the router's matches as they load, because the history
 * moves at once while those matches wait on a route's chunk still on its
 * way, and the window must know a routed place stands from the moment its
 * entry is written (`window-history.ts`).
 */
export function useWindowPlace(): WindowPlace {
  const router = useRouter();
  const access = useRouteAccess();
  const { pathname, href, search } = useHistoryLocation();
  const matches = matchesAt(router, pathname);

  return useMemo(
    () => windowPlaceOf(matches, access, href, search),
    [matches, access, href, search],
  );
}

/**
 * What a part draws of where the window stands, `select`ed from it (`useWindowPlace`),
 * a value compared by identity: the part is drawn again only as that answer moves,
 * so one drawing which place stands, not the address, holds as the window moves
 * from one task's address to another's.
 */
export function useWindowPlaceOf<Answer>(select: (here: WindowPlace) => Answer): Answer {
  const router = useRouter();
  const access = useRouteAccess();
  const { history } = router;

  return useSyncExternalStore(history.subscribe, () => {
    const { pathname, href, search } = entryOf(history);

    return select(windowPlaceOf(matchesAt(router, pathname), access, href, search));
  });
}

/**
 * Where the window stands as it is called, as `useWindowPlace` reads it, for
 * a door that acts on it at a press: its holder draws nothing of it, so is
 * drawn again for no move of the window.
 */
export function useWindowPlaceNow(): () => WindowPlace {
  const router = useRouter();
  const access = useRouteAccess();

  return () => {
    const { pathname, href, search } = router.history.location;

    return windowPlaceOf(router.matchRoutes(pathname), access, href, search);
  };
}
