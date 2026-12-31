import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { LINK_DESTINATION, type LinkDestination, taskLinkStep } from "@repo/features/link-grammar";
import { TASK_REGION } from "@repo/features/tasks-model";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { SETTINGS_PAGE_TITLE } from "@repo/settings/settings-views";
import type { StripTab } from "@repo/ui/tab-strip-model";
import {
  type HistoryLocation,
  type RouterHistory,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { adminLinkFields, adminViewWords } from "../admin/routing.js";
import {
  ADMIN_WORDS,
  AUTOMATION_RUNS_WORDS,
  AUTOMATIONS_WORDS,
  DRAFTS_AND_SENT_WORDS,
  HOME_WORDS,
  INBOX_WORDS,
  NAMED_STEP,
  type NamedStep,
  NEW_AUTOMATION_WORDS,
  SEARCH_WORDS,
  SETTINGS_WORDS,
  type StepTitleTasks,
  taskName,
  VERSION_HISTORY_WORDS,
} from "../history-titles.js";
import { listedInboxChoice } from "../inbox-choice.js";
import {
  agentPageLinks,
  inboxItemPlace,
  LINK_THING,
  type LinkAtHand,
  type LinkThing,
  slugOf,
  type WindowAt,
} from "../links-at-hand-model.js";
import {
  adminRouteStands,
  type RouteAccess,
  settingsSubRouteStands,
  useRouteAccess,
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
import { sameEntryIndex } from "./history-entry.js";
import type { PanelRouteId } from "./link-places.js";
import { PLACE_BINDING, type PlaceBinding } from "./place-binding.js";
import { type PlaceParams, placeParamsOf } from "./place-params.js";
import { type ManagerStep, openPanelTab, type TaskStep } from "./task-step.js";
import type { StepTitle } from "./window-steps.js";

export const NARROW_BACK = {
  NARROW_ROOM: "narrow-room",
  EVERY_ROOM: "every-room",
  PANE: "pane",
} as const;

type NarrowBack = (typeof NARROW_BACK)[keyof typeof NARROW_BACK];

interface PlaceNaming {
  readonly historyTask: string | undefined;
  readonly itemTask: (itemId: string) => string | undefined;
  readonly taskStep: TaskStep | undefined;
  readonly managerStep: ManagerStep | undefined;
}

export interface PlaceThere {
  readonly historyTask: string | undefined;
  readonly taskStep: TaskStep | undefined;
  readonly taskStands: (taskId: string) => boolean;
  readonly columnStands: (taskId: string, column: StripTab | undefined) => boolean;
  readonly automationStands: (automationId: string) => boolean;
  readonly agentOnNoTask: (agentId: string) => boolean;
}

interface PlaceShown {
  readonly historyTask: string | undefined;
  readonly taskStep: TaskStep | undefined;
  readonly columnKnown: boolean;
}

interface PlaceLinks {
  readonly tasks: TasksControl;
  readonly rows: TaskListRows;
  readonly views: RoutedViews;
  readonly at: WindowAt;
  readonly listed: string;
  readonly under: () => readonly LinkAtHand[];
}

export interface PlaceDeclaration {
  readonly routes: readonly PanelRouteId[];
  readonly claims: (params: PlaceParams, access: RouteAccess) => boolean;
  readonly gate: (params: PlaceParams, access: RouteAccess) => boolean;
  readonly stillThere: (params: PlaceParams, there: PlaceThere) => boolean;
  readonly binding: PlaceBinding;
  readonly overThePlan: boolean;
  readonly inTaskPlace: boolean;
  readonly listedOnly: boolean;
  readonly title: (
    tasks: StepTitleTasks,
    under: () => StepTitle | undefined,
    views: RoutedViews,
  ) => StepTitle | undefined;
  readonly named: (params: PlaceParams, naming: PlaceNaming) => NamedStep | undefined;
  readonly links: (held: PlaceLinks) => readonly LinkAtHand[];
  readonly narrowBack: NarrowBack | undefined;
  readonly surfaces: (params: PlaceParams, shown: PlaceShown) => readonly OpenSurface[];
  readonly draft: (params: PlaceParams) => string | undefined;
}

function workspaceGate(params: PlaceParams, access: RouteAccess): boolean {
  return params.workspace === undefined || workspaceRouteStands(params.workspace, access);
}

function listedChoiceTask(
  chosen: InboxChoice | undefined,
  tasks: StepTitleTasks,
): string | undefined {
  if (chosen === undefined || !("taskId" in chosen)) return undefined;
  const listedId = tasks.workspace?.id;

  if (listedId === undefined) return chosen.taskId;

  return tasks.rows.task(chosen.taskId)?.workspaceId === listedId ? chosen.taskId : undefined;
}

export const AUTOMATION_ROUTE = "/places/$workspace/automation-pages/automation/$automationId/";

export const AUTOMATION_EDIT_ROUTE =
  "/places/$workspace/automation-pages/automation/$automationId/edit";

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

function automationsTitle(place: AutomationsPlace, views: RoutedViews): StepTitle {
  const detail = automationsDetail(place, views);

  return detail === undefined ? { label: AUTOMATIONS_WORDS } : { label: AUTOMATIONS_WORDS, detail };
}

function noDraft(): undefined {
  return undefined;
}

function everyAddress(): boolean {
  return true;
}

function stepLink(place: LinkDestination, thing: LinkThing, workspace: string): LinkAtHand {
  return { link: { workspace, place }, thing, step: true };
}

function withinLink(place: LinkDestination, thing: LinkThing, workspace: string): LinkAtHand {
  return { link: { workspace, place }, thing };
}

function versionLinks({ tasks, at }: PlaceLinks): readonly LinkAtHand[] {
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

  const revision = tasks.history.selected;
  const listedAlone = at.narrow === true && tasks.history.listed;

  if (revision === undefined || listedAlone) return [{ ...task, step: true }];

  return [
    stepLink({ kind: LINK_DESTINATION.VERSION, taskId, revision }, LINK_THING.VERSION, workspace),
    task,
  ];
}

export function tabSurface(
  taskId: string,
  tab: SidePanelTab | MainTab,
  side: boolean,
): OpenSurface {
  return { ...stripTabSurface(tab, taskId), side };
}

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

export const ROUTED_PLACE = {
  SETTINGS: {
    routes: ["/$workspace/settings", "/app/settings"],
    claims: everyAddress,
    gate: (params) =>
      params.page === undefined ||
      params.sub === undefined ||
      settingsSubRouteStands(params.page, params.sub),
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: false,
    inTaskPlace: false,
    listedOnly: false,
    title: (_tasks, _under, views) =>
      views.settings === undefined
        ? { label: SETTINGS_WORDS }
        : { label: SETTINGS_WORDS, detail: SETTINGS_PAGE_TITLE[views.settings] },
    named: () => undefined,
    links: ({ tasks, at, listed, under }) => {
      if (at.settings === undefined) return under();
      const { view, sub, workspace } = at.settings;
      const slug = workspace === undefined ? listed : slugOf(tasks.workspaces, workspace.id);

      const place: LinkDestination =
        at.narrow === true && at.settings.listed === true
          ? { kind: LINK_DESTINATION.SETTINGS }
          : sub === undefined
            ? { kind: LINK_DESTINATION.SETTINGS, page: view }
            : { kind: LINK_DESTINATION.SETTINGS, page: view, sub };

      return [stepLink(place, LINK_THING.SETTINGS, slug)];
    },
    narrowBack: NARROW_BACK.NARROW_ROOM,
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
    title: (_tasks, under, views) =>
      views.admin === undefined
        ? under()
        : { label: ADMIN_WORDS, detail: adminViewWords(views.admin) },
    named: () => undefined,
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
    named: (params) =>
      params.userId === undefined ? undefined : { kind: NAMED_STEP.PERSON, userId: params.userId },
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
    surfaces: (params) => [{ surface: PRODUCT_SURFACE.PERSON, of: params.userId }],
    draft: noDraft,
  },
  DRAFTS: {
    routes: ["/places/$workspace/drafts"],
    claims: everyAddress,
    gate: workspaceGate,
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: false,
    listedOnly: true,
    title: () => ({ label: DRAFTS_AND_SENT_WORDS }),
    named: () => undefined,
    links: () => [],
    narrowBack: undefined,
    surfaces: () => [],
    draft: noDraft,
  },
  SEARCH: {
    routes: ["/places/$workspace/search"],
    claims: everyAddress,
    gate: workspaceGate,
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: false,
    listedOnly: true,
    title: () => ({ label: SEARCH_WORDS }),
    named: () => undefined,
    links: () => [],
    narrowBack: undefined,
    surfaces: () => [],
    draft: noDraft,
  },
  AUTOMATIONS: {
    routes: ["/places/$workspace/automation-pages"],
    claims: everyAddress,
    gate: workspaceGate,
    stillThere: (params, there) =>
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

      if (place.kind === AUTOMATIONS_PAGE.NEW) {
        return [withinLink(list, LINK_THING.AUTOMATIONS, listed)];
      }

      return [stepLink(list, LINK_THING.AUTOMATIONS, listed)];
    },
    narrowBack: NARROW_BACK.NARROW_ROOM,
    surfaces: () => [{ surface: PRODUCT_SURFACE.AUTOMATIONS }],
    draft: (params) => params.automationId,
  },
  VERSION_HISTORY: {
    routes: ["/version-history"],
    claims: everyAddress,
    gate: everyAddress,
    stillThere: (_params, there) =>
      there.historyTask === undefined || there.taskStands(there.historyTask),
    binding: PLACE_BINDING.KEPT,
    overThePlan: false,
    inTaskPlace: true,
    listedOnly: true,
    title: (tasks, under) => {
      if (tasks.boundFor === undefined) return under();
      const name = taskName(tasks, tasks.boundFor);

      return name === undefined ? undefined : { label: name, detail: VERSION_HISTORY_WORDS };
    },
    named: (_params, { historyTask }) =>
      historyTask === undefined
        ? undefined
        : { kind: NAMED_STEP.VERSION_HISTORY, taskId: historyTask },
    links: (held) => (held.tasks.boundFor === undefined ? held.under() : versionLinks(held)),
    narrowBack: NARROW_BACK.NARROW_ROOM,
    surfaces: (_params, { historyTask }) =>
      historyTask === undefined
        ? []
        : [{ surface: PRODUCT_SURFACE.VERSION_HISTORY, of: historyTask }],
    draft: (params) => params.taskId,
  },
  AGENT: {
    routes: ["/places/$workspace/agent/$agentId/"],
    claims: everyAddress,
    gate: workspaceGate,
    stillThere: (params, there) =>
      params.agentId !== undefined && there.agentOnNoTask(params.agentId),
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: true,
    listedOnly: true,
    title: (tasks, under) => (tasks.agentView.agentId === undefined ? under() : { label: "Agent" }),
    named: (params, { managerStep }) =>
      params.agentId === undefined || managerStep === undefined
        ? undefined
        : { kind: NAMED_STEP.MANAGER, agentId: params.agentId, step: managerStep },
    links: ({ tasks, listed, under }) => {
      const { agentId } = tasks.agentView;

      return agentId === undefined ? under() : agentPageLinks(listed, agentId);
    },
    narrowBack: undefined,
    surfaces: (params) => [{ surface: PRODUCT_SURFACE.AGENT, of: params.agentId }],
    draft: noDraft,
  },
  TASK: {
    routes: ["/places/$workspace/task/$taskId"],
    claims: everyAddress,
    gate: everyAddress,
    stillThere: (_params, { taskStep, taskStands, columnStands }) =>
      taskStep === undefined ||
      (taskStands(taskStep.taskId) && columnStands(taskStep.taskId, taskStep.column)),
    binding: PLACE_BINDING.TASK,
    overThePlan: false,
    inTaskPlace: false,
    listedOnly: true,
    title: (_tasks, under) => under(),
    named: (_params, { taskStep }) => {
      if (taskStep === undefined) return undefined;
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
    surfaces: (_params, { taskStep, columnKnown }) => taskSurfaces(taskStep, columnKnown),
    draft: noDraft,
  },
  HOME: {
    routes: ["/places/$workspace/", "/places/app"],
    claims: workspaceGate,
    gate: workspaceGate,
    stillThere: () => true,
    binding: PLACE_BINDING.NONE,
    overThePlan: false,
    inTaskPlace: false,
    listedOnly: true,
    title: () => ({ label: HOME_WORDS }),
    named: () => undefined,
    links: ({ listed }) => [stepLink({ kind: LINK_DESTINATION.HOME }, LINK_THING.HOME, listed)],
    narrowBack: undefined,
    surfaces: () => [{ surface: PRODUCT_SURFACE.HOME }],
    draft: noDraft,
  },
  UNKNOWN_WORKSPACE: {
    routes: ["/places/$workspace/"],
    claims: (params, access) =>
      params.workspace !== undefined && !workspaceRouteStands(params.workspace, access),
    gate: () => false,
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: true,
    listedOnly: false,
    title: () => undefined,
    named: () => undefined,
    links: () => [],
    narrowBack: undefined,
    surfaces: () => [],
    draft: noDraft,
  },
  INBOX: {
    routes: ["/places/$workspace/inbox"],
    claims: everyAddress,
    gate: workspaceGate,
    stillThere: () => true,
    binding: PLACE_BINDING.KEPT,
    overThePlan: true,
    inTaskPlace: true,
    listedOnly: true,
    title: (tasks, under, views) => {
      if (!views.inbox.open) return under();
      const holder = listedChoiceTask(views.inbox.chosen, tasks);
      const detail = taskName(tasks, holder);

      return { label: INBOX_WORDS, detail };
    },
    named: (params, { itemTask }) => {
      const holder = params.itemId === undefined ? undefined : itemTask(params.itemId);

      return { kind: NAMED_STEP.INBOX, taskId: holder, itemId: params.itemId };
    },
    links: ({ tasks, rows, views, at, listed, under }) => {
      if (!views.inbox.open) return under();

      const inboxPlace: LinkDestination = { kind: LINK_DESTINATION.INBOX };

      const inbox = stepLink(inboxPlace, LINK_THING.INBOX, listed);

      const chosen = listedInboxChoice(views.inbox.chosen, {
        workspace: tasks.workspace,
        task: rows.task,
      });

      if (chosen === undefined) return [inbox];
      const item = inboxItemPlace(chosen);

      if (at.narrow === true || tasks.inboxView.single === true) {
        return [
          stepLink(item, LINK_THING.INBOX_ITEM, listed),
          withinLink(inboxPlace, LINK_THING.INBOX, listed),
        ];
      }

      return [withinLink(item, LINK_THING.INBOX_ITEM, listed), inbox];
    },
    narrowBack: NARROW_BACK.EVERY_ROOM,
    surfaces: () => [{ surface: PRODUCT_SURFACE.INBOX }],
    draft: noDraft,
  },
} as const satisfies { readonly [Name in string]: PlaceDeclaration };

export type RoutedPlace = (typeof ROUTED_PLACE)[keyof typeof ROUTED_PLACE];

const PLACES: readonly RoutedPlace[] = Object.values(ROUTED_PLACE);

export interface RouteMatchSeen {
  readonly routeId: string;
  readonly params: PlaceParams;
}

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

function atRoute(matches: readonly RouteMatchSeen[], routeId: string): boolean {
  return matches.some((match) => match.routeId === routeId);
}

function workspaceAt(step: string | undefined, access: RouteAccess): string | undefined {
  return step === undefined ? undefined : (workspaceOfSlug(access.workspaces, step)?.id ?? step);
}

export function sameDraftAt(
  from: readonly RouteMatchSeen[],
  to: readonly RouteMatchSeen[],
  access: RouteAccess,
): boolean {
  const place = routedPlaceOf(from, access);

  if (place === undefined || routedPlaceOf(to, access) !== place) return false;

  if (atRoute(from, AUTOMATION_EDIT_ROUTE) && atRoute(to, AUTOMATION_ROUTE)) return false;
  const was = placeParamsOf(from);
  const goes = placeParamsOf(to);

  if (workspaceAt(was.workspace, access) !== workspaceAt(goes.workspace, access)) return false;
  const draft = place.draft(was);

  return draft !== undefined && draft === place.draft(goes);
}

export function stepPlaceOf(
  matches: readonly RouteMatchSeen[],
  access: RouteAccess,
  taskStep: TaskStep | undefined,
): RoutedPlace | undefined {
  return taskStep === undefined ? routedPlaceOf(matches, access) : ROUTED_PLACE.TASK;
}

export function stepWorkspaceOf(
  matches: readonly RouteMatchSeen[],
  access: RouteAccess,
  taskStep: TaskStep | undefined,
): string | undefined {
  return stepPlaceOf(matches, access, taskStep)?.listedOnly === true
    ? placeParamsOf(matches).workspace
    : undefined;
}

export function routedStepStands(
  matches: readonly RouteMatchSeen[],
  access: RouteAccess,
  there: PlaceThere,
): boolean {
  const place = stepPlaceOf(matches, access, there.taskStep);

  if (place === undefined) return true;
  const params = placeParamsOf(matches);

  if (!place.gate(params, access) || !place.stillThere(params, there)) return false;

  return (
    !place.listedOnly ||
    params.workspace === undefined ||
    workspaceRouteStands(params.workspace, access)
  );
}

type Router = ReturnType<typeof useRouter>;

const entriesRead = new WeakMap<RouterHistory, HistoryLocation>();

function entryOf(history: RouterHistory): HistoryLocation {
  const now = history.location;
  const read = entriesRead.get(history);

  if (read?.href === now.href && sameEntryIndex(read, now)) return read;
  entriesRead.set(history, now);

  return now;
}

type HistoryRead<Reading> = (history: RouterHistory) => Reading;

type Subscribe = (listener: () => void) => () => void;

const readingSubscribes = new WeakMap<RouterHistory, Map<HistoryRead<unknown>, Subscribe>>();

function readingSubscribe(history: RouterHistory, read: HistoryRead<unknown>): Subscribe {
  const reads = readingSubscribes.get(history) ?? new Map<HistoryRead<unknown>, Subscribe>();
  const kept = reads.get(read);

  if (kept !== undefined) return kept;

  const subscribe: Subscribe = (listener) => {
    let heard = read(history);

    return history.subscribe(() => {
      const now = read(history);

      if (Object.is(now, heard)) return;
      heard = now;
      listener();
    });
  };

  reads.set(read, subscribe);
  readingSubscribes.set(history, reads);

  return subscribe;
}

export function useHistoryReading<Reading>(read: HistoryRead<Reading>): Reading {
  const { history } = useRouter();

  return useSyncExternalStore(readingSubscribe(history, read), () => read(history));
}

const matchedAt = new WeakMap<
  object,
  { readonly pathname: string; readonly matches: readonly RouteMatchSeen[] }
>();

function matchesAt(router: Router, pathname: string): readonly RouteMatchSeen[] {
  const table: object = router.routeTree;
  const last = matchedAt.get(table);

  if (last?.pathname === pathname) return last.matches;
  const matches = router.matchRoutes(pathname);
  matchedAt.set(table, { pathname, matches });

  return matches;
}

function useHistoryLocation(): HistoryLocation {
  return useHistoryReading(entryOf);
}

function sameRouteIds(
  shown: readonly { readonly routeId: string }[],
  asked: readonly { readonly routeId: string }[],
): boolean {
  return (
    shown.length === asked.length &&
    shown.every((match, at) => match.routeId === asked[at]?.routeId)
  );
}

export function useRoutesLeft(): boolean {
  const router = useRouter();

  const shown = useRouterState({
    select: (state) => (state.status === "pending" ? state.matches : undefined),
  });

  const { pathname } = useHistoryLocation();

  return shown !== undefined && !sameRouteIds(shown, matchesAt(router, pathname));
}

export interface WindowPlace {
  readonly place: RoutedPlace | undefined;
  readonly href: string;
  readonly leaf: string | undefined;
  readonly params: PlaceParams;
  readonly search: Readonly<Record<string, string>>;
}

function windowPlaceOf(
  matches: readonly RouteMatchSeen[],
  access: RouteAccess,
  href: string,
  search: string,
  place: RoutedPlace | undefined = routedPlaceOf(matches, access),
): WindowPlace {
  return {
    place,
    href,
    leaf: matches.at(-1)?.routeId,
    params: matches.at(-1)?.params ?? {},
    search: Object.fromEntries(new URLSearchParams(search)),
  };
}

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

export function useWindowPlaceOf<Answer>(select: (here: WindowPlace) => Answer): Answer {
  const router = useRouter();
  const access = useRouteAccess();
  const { history } = router;

  return useSyncExternalStore(readingSubscribe(history, entryOf), () => {
    const { pathname, href, search } = entryOf(history);

    return select(windowPlaceOf(matchesAt(router, pathname), access, href, search));
  });
}

export function useWindowPlaceAt(place: RoutedPlace): WindowPlace | undefined {
  const router = useRouter();
  const access = useRouteAccess();
  const { history } = router;

  const entry = useSyncExternalStore(readingSubscribe(history, entryOf), () => {
    const now = entryOf(history);

    return routedPlaceOf(matchesAt(router, now.pathname), access) === place ? now : undefined;
  });

  return useMemo(
    () =>
      entry === undefined
        ? undefined
        : windowPlaceOf(matchesAt(router, entry.pathname), access, entry.href, entry.search, place),
    [router, access, entry, place],
  );
}

export function useWindowPlaceNow(): () => WindowPlace {
  const router = useRouter();
  const access = useRouteAccess();

  return useCallback(() => {
    const { pathname, href, search } = router.history.location;

    return windowPlaceOf(router.matchRoutes(pathname), access, href, search);
  }, [router, access]);
}
