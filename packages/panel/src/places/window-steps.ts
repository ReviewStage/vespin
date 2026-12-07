import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { linkOf, type ReadLink } from "@repo/features/link-grammar";
import { cardTitle } from "@repo/features/plain-words";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { type StripTab, tabKey, taggedStripTab } from "@repo/ui/tab-strip-model";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type HistoryLocation, useRouter } from "@tanstack/react-router";
import { Schema } from "effect";
import { useRef, useSyncExternalStore } from "react";
import type { AutomationsRoute } from "../automations-route.js";
import { liveStepTitle, type NamedStep } from "../history-titles.js";
import type { InboxRoute } from "../inbox-route.js";
import {
  inboxItemsQuery,
  managerChatQuery,
  managerChatThreadQuery,
  workspaceMembersQuery,
} from "../live-reads.js";
import { type RouteAccess, useRouteAccess } from "../route-gates.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { usePlainLinkNames } from "../tasks/use-link-standing.js";
import type { InboxChoice, TasksControl } from "../tasks/use-tasks-tab.js";
import type { HistoryRows } from "./history-rows.js";
import { type PlaceParams, placeParamsOf } from "./place-params.js";
import {
  type PlaceThere,
  ROUTED_PLACE,
  type RoutedPlace,
  type RouteMatchSeen,
  routedPlaceOf,
  routedStepStands,
  stepPlaceOf,
  stepWorkspaceOf,
} from "./routed-places.js";
import {
  type ManagerStep,
  type SideStep,
  STEP_WITHIN,
  type StepShown,
  sameStepShown,
  sameSubStep,
  stepWithin,
  stoodAlike,
  type TaskStep,
} from "./task-step.js";

export const MOUSE_BUTTON = {
  BACK: 3,
  FORWARD: 4,
} as const;

const RECENT_KEPT = 40;

const ROUTED_KIND = "routed";

const SAVED_HOME_KIND = "home";

const SAVED_TASK_KIND = "plan";

export interface Place {
  readonly kind: typeof ROUTED_KIND;
  readonly address: string;
  readonly side?: SideStep;
  readonly task?: TaskStep | undefined;
  readonly manager?: ManagerStep | undefined;
}

type TaskPlace = Place & { readonly task: TaskStep };

export function isTaskPlace(place: Place | undefined): place is TaskPlace {
  return place?.task !== undefined;
}

export function taskPlace(address: string, task: TaskStep): TaskPlace {
  return { kind: ROUTED_KIND, address, task };
}

export interface StepTitle {
  readonly label: string;
  readonly detail?: string | undefined;
  readonly panes?: StepPanes | undefined;
}

interface StepPanes {
  readonly column?: string | undefined;
  readonly side?: string | undefined;
}

export type Titled = Place & { readonly title?: StepTitle | undefined };

export interface StepEntry {
  readonly number: number;
  readonly address: string;
  readonly place: Place;
}

export interface KnownSteps {
  readonly entries: readonly StepEntry[];
  readonly at: number;
}

export const STEP_WRITE = {
  PUSH: "push",
  REPLACE: "replace",
} as const;

type StepWriteKind = (typeof STEP_WRITE)[keyof typeof STEP_WRITE];

export interface StepWrite {
  readonly kind: StepWriteKind;
  readonly address: string;
  readonly place: Place;
}

export interface SavedStep {
  readonly place: Place;
  readonly index: number;
}

interface SavedTaskPlace extends TaskStep {
  readonly kind: typeof SAVED_TASK_KIND;
}

interface HeldStep {
  readonly place: Place | SavedTaskPlace;
  readonly index: number;
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    readonly step?: HeldStep;
  }
}

const isSavedStep = Schema.is(
  Schema.Struct({ index: Schema.Int, place: Schema.Struct({ kind: Schema.String }) }),
);

function titleOf(place: Titled | undefined): StepTitle | undefined {
  return place?.title;
}

function sameTitle(one: Place, other: Place): boolean {
  const mine = titleOf(one);
  const theirs = titleOf(other);

  return mine?.label === theirs?.label && mine?.detail === theirs?.detail;
}

function choiceTask(choice: InboxChoice): string | undefined {
  return "taskId" in choice ? choice.taskId : undefined;
}

export function samePage(one: Place, other: Place): boolean {
  if (one.task === undefined && other.task === undefined) return one.address === other.address;

  return (
    one.task !== undefined && other.task !== undefined && one.task.taskId === other.task.taskId
  );
}

function shownOf(place: Place): StepShown {
  return place.task ?? { side: place.side, manager: place.manager };
}

export function sameStep(one: Place | undefined, other: Place): boolean {
  return one !== undefined && samePage(one, other) && sameStepShown(shownOf(one), shownOf(other));
}

function sameScreen(one: Place, other: Place): boolean {
  return samePage(one, other) && stoodAlike(shownOf(one), shownOf(other));
}

export function recentAfter(
  recent: readonly Place[],
  place: Place,
  replaced: Place | undefined,
): readonly Place[] {
  const rest = recent.filter(
    (each) => !sameScreen(each, place) && (replaced === undefined || !sameScreen(each, replaced)),
  );

  return [place, ...rest].slice(0, RECENT_KEPT);
}

export function samePlaceSubStep(one: Place, other: Place): boolean {
  return sameSubStep(shownOf(one), shownOf(other));
}

export function routedPlace(address: string): Place {
  return { kind: ROUTED_KIND, address };
}

function searchOf(address: string): URLSearchParams {
  return new URL(address, "https://panel.invalid").searchParams;
}

export function pathOf(address: string): string {
  return new URL(address, "https://panel.invalid").pathname;
}

const MATCHES_KEPT = 256;

const addressMatches = new WeakMap<object, Map<string, readonly RouteMatchSeen[]>>();

export function matchesAt(
  router: Pick<ReturnType<typeof useRouter>, "matchRoutes">,
  address: string,
): readonly RouteMatchSeen[] {
  let kept = addressMatches.get(router);

  if (kept === undefined) {
    kept = new Map();
    addressMatches.set(router, kept);
  }

  const known = kept.get(address);

  if (known !== undefined) return known;

  const matches = router
    .matchRoutes(pathOf(address))
    .map(({ routeId, params }) => ({ routeId, params }));

  if (kept.size >= MATCHES_KEPT) kept.clear();
  kept.set(address, matches);

  return matches;
}

export function addressOf(link: ReadLink): string {
  const url = new URL(linkOf(link.place, link.workspace));

  return `${url.pathname}${url.search}${url.hash}`;
}

export function visitWrite(
  steps: KnownSteps,
  place: Place,
  address: string,
  up: Place | undefined,
  opened: boolean,
  onTaskRoute: (address: string) => boolean,
): StepWrite | undefined {
  const standing = steps.entries[steps.at];
  const wentUp = up !== undefined && sameStep(up, place);

  const routedHere =
    standing !== undefined &&
    standing.place.task === undefined &&
    place.task !== undefined &&
    (standing.address === address || onTaskRoute(standing.address));

  const within =
    standing !== undefined && samePage(standing.place, place)
      ? stepWithin(shownOf(standing.place), shownOf(place), { opened })
      : STEP_WITHIN.VISIT;

  if (standing !== undefined && (wentUp || within === STEP_WITHIN.SETTLE || routedHere)) {
    return { kind: STEP_WRITE.REPLACE, address, place };
  }

  if (standing !== undefined && within === STEP_WITHIN.SAME) {
    const moved =
      !stoodAlike(shownOf(standing.place), shownOf(place)) ||
      !sameTitle(standing.place, place) ||
      standing.address !== address;

    return moved ? { kind: STEP_WRITE.REPLACE, address, place } : undefined;
  }

  return { kind: STEP_WRITE.PUSH, address, place };
}

export function nearest(
  steps: KnownSteps,
  step: -1 | 1,
  reachable: (place: Place) => boolean,
): number | undefined {
  const standing = steps.entries[steps.at]?.place;

  for (let at = steps.at + step; at >= 0 && at < steps.entries.length; at += step) {
    const place = steps.entries[at]?.place;

    if (place !== undefined && reachable(place) && !sameStep(standing, place)) return at;
  }

  return undefined;
}

export function awayFrom(
  steps: KnownSteps,
  reachable: (place: Place) => boolean,
  samePlace: (one: Place, other: Place) => boolean,
): number | undefined {
  const standing = steps.entries[steps.at]?.place;

  for (let at = steps.at - 1; at >= 0; at -= 1) {
    const place = steps.entries[at]?.place;

    if (place === undefined || !reachable(place)) continue;

    if (standing === undefined || !samePlace(standing, place)) return at;
  }

  return undefined;
}

const HISTORY_PAGE = {
  TASK: "task",
  ROUTED: "routed",
} as const;

export interface HistoryPage {
  readonly kind: (typeof HISTORY_PAGE)[keyof typeof HISTORY_PAGE];
  readonly of: string | undefined;
}

export interface StepRouting {
  readonly routed: RoutedPlace | undefined;
  readonly params: PlaceParams;
}

export interface HistoryStep {
  readonly number: number;
  readonly place: Place;
  readonly title: StepTitle | undefined;
  readonly page: HistoryPage;
}

export interface ListedSteps {
  readonly back: readonly HistoryStep[];
  readonly forward: readonly HistoryStep[];
}

const LISTED_STEPS = 15;

function pageOf(place: Place): HistoryPage {
  return place.task === undefined
    ? { kind: HISTORY_PAGE.ROUTED, of: place.address }
    : { kind: HISTORY_PAGE.TASK, of: place.task.taskId };
}

export function sameHistoryPage(one: HistoryPage, other: HistoryPage): boolean {
  return one.kind === other.kind && one.of === other.of;
}

function listedSteps(
  steps: KnownSteps,
  way: -1 | 1,
  reachable: (place: Place) => boolean,
  named: (place: Place) => StepTitle | undefined,
): HistoryStep[] {
  const listed: HistoryStep[] = [];
  let from = steps.at;

  while (listed.length < LISTED_STEPS) {
    const at = nearest({ entries: steps.entries, at: from }, way, reachable);
    const entry = at === undefined ? undefined : steps.entries[at];

    if (at === undefined || entry === undefined) break;
    listed.push({
      number: entry.number,
      place: entry.place,
      title: named(entry.place),
      page: pageOf(entry.place),
    });
    from = at;
  }

  return listed;
}

export interface AwayStep {
  readonly title: StepTitle | undefined;
}

export interface HistoryReading {
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly steps: ListedSteps;
  readonly away: AwayStep | undefined;
}

export function readingOf(
  steps: KnownSteps,
  reachable: (place: Place) => boolean,
  named: (place: Place) => StepTitle | undefined,
  samePlace: (one: Place, other: Place) => boolean,
): HistoryReading {
  return {
    canGoBack: nearest(steps, -1, reachable) !== undefined,
    canGoForward: nearest(steps, 1, reachable) !== undefined,
    steps: {
      back: listedSteps(steps, -1, reachable, named),
      forward: listedSteps(steps, 1, reachable, named),
    },
    away: awayStep(steps, reachable, named, samePlace),
  };
}

function sameStepTitle(one: StepTitle | undefined, other: StepTitle | undefined): boolean {
  return (
    one?.label === other?.label &&
    one?.detail === other?.detail &&
    one?.panes?.column === other?.panes?.column &&
    one?.panes?.side === other?.panes?.side
  );
}

function sameSteps(one: readonly HistoryStep[], other: readonly HistoryStep[]): boolean {
  return (
    one.length === other.length &&
    one.every((step, index) => {
      const theirs = other[index];

      return (
        theirs !== undefined &&
        step.number === theirs.number &&
        sameHistoryPage(step.page, theirs.page) &&
        sameStepTitle(step.title, theirs.title)
      );
    })
  );
}

export function sameReading(one: HistoryReading, other: HistoryReading): boolean {
  return (
    one.canGoBack === other.canGoBack &&
    one.canGoForward === other.canGoForward &&
    sameSteps(one.steps.back, other.steps.back) &&
    sameSteps(one.steps.forward, other.steps.forward) &&
    (one.away === undefined) === (other.away === undefined) &&
    sameStepTitle(one.away?.title, other.away?.title)
  );
}

function awayStep(
  steps: KnownSteps,
  reachable: (place: Place) => boolean,
  named: (place: Place) => StepTitle | undefined,
  samePlace: (one: Place, other: Place) => boolean,
): AwayStep | undefined {
  const at = awayFrom(steps, reachable, samePlace);
  const place = at === undefined ? undefined : steps.entries[at]?.place;

  return place === undefined ? undefined : { title: named(place) };
}

function taggedSide(side: SideStep): SideStep {
  return side === null || side === undefined ? side : taggedStripTab(side);
}

function taggedPlace(place: Place): Place {
  const { task } = place;

  if (task === undefined) {
    const side = taggedSide(place.side);

    return side === place.side ? place : { ...place, side };
  }

  const column = task.column === undefined ? undefined : taggedStripTab(task.column);
  const side = taggedSide(task.side);
  const panelTab = task.panel?.tab === undefined ? undefined : taggedStripTab(task.panel.tab);

  if (column === task.column && side === task.side && panelTab === task.panel?.tab) return place;
  const panel = task.panel === undefined ? undefined : { ...task.panel, tab: panelTab };

  return { ...place, task: { ...task, column, side, panel } };
}

const WRITTEN_STATE_KEYS: ReadonlySet<string> = new Set([
  "key",
  "__TSR_key",
  "__TSR_index",
  "__hashScrollIntoViewOptions",
  "step",
]);

function namesNoState(state: HistoryLocation["state"]): boolean {
  return Object.keys(state).every((key) => WRITTEN_STATE_KEYS.has(key));
}

export function movesNowhere(
  standing: Pick<HistoryLocation, "href" | "state">,
  next: Pick<HistoryLocation, "href" | "state">,
): boolean {
  return next.href === standing.href && namesNoState(next.state) && namesNoState(standing.state);
}

export function savedStepOf(location: HistoryLocation): SavedStep | undefined {
  const { step } = location.state;

  if (!isSavedStep(step)) return undefined;
  const kind: string = step.place.kind;

  if (kind === SAVED_HOME_KIND) return { ...step, place: routedPlace(location.href) };
  const held = step.place;

  if (held.kind === SAVED_TASK_KIND) {
    const { taskId, panel, column, side } = held;

    return {
      ...step,
      place: taggedPlace(taskPlace(location.href, { taskId, panel, column, side })),
    };
  }

  const place = taggedPlace(held);

  return place === held ? { ...step, place: held } : { ...step, place };
}

export function savesStep(location: HistoryLocation): boolean {
  return savedStepOf(location) !== undefined;
}

export function savedTaskOf(location: HistoryLocation): string | undefined {
  return savedStepOf(location)?.place.task?.taskId;
}

type RouteMatches = readonly RouteMatchSeen[];

export interface StepReach {
  readonly reachable: (to: Place) => boolean;
  readonly standsIn: (to: Place, workspaceId: string) => boolean;
  readonly historyTaskOf: (matches: RouteMatches) => string | undefined;
}

export function useStepReach(input: {
  readonly access: RouteAccess;
  readonly tasks: Pick<
    TasksControl,
    "boundFor" | "listFailed" | "mainTabs" | "workspace" | "workspaces" | "agentsCarried"
  >;
  readonly rows: HistoryRows;
  readonly columnSeen: boolean;
  readonly automations: Pick<AutomationsRoute, "deletedNow">;
}): StepReach {
  const { access, tasks, rows, columnSeen, automations } = input;
  const { boundFor } = tasks;
  const router = useRouter();
  const { agents, paging } = useTaskListCollections();
  const knownColumns = useRef(new Map<string, ReadonlySet<string>>()).current;

  if (columnSeen && boundFor !== undefined) {
    knownColumns.set(boundFor, new Set(tasks.mainTabs.tabs.map(tabKey)));
  }

  const listedWorkspace = tasks.workspace?.id;

  const historyTaskOf = (matches: RouteMatches) => {
    if (routedPlaceOf(matches, access) !== ROUTED_PLACE.VERSION_HISTORY) return undefined;
    const params: Readonly<Record<string, string | undefined>> = matches.at(-1)?.params ?? {};
    const { workspace, taskId } = params;

    if (workspace === undefined || taskId === undefined) return undefined;
    const home = workspaceOfSlug(tasks.workspaces, workspace)?.id;

    return (home === undefined ? undefined : rows.everStepped(home, taskId)) ?? taskId;
  };

  const columnStands = (taskId: string, tab: StripTab | undefined) => {
    const column = knownColumns.get(taskId);

    return tab === undefined || column === undefined || column.has(tabKey(tab));
  };

  const taskStands = (taskId: string) =>
    taskId === boundFor ||
    tasks.listFailed ||
    !rows.everListed(taskId) ||
    rows.task(taskId) !== undefined;

  const agentOnNoTask = (agentId: string): boolean => {
    if (!tasks.agentsCarried) return false;
    const agent = agents.get(agentId);

    return agent === undefined ? !paging.complete() : agent.taskId === null;
  };

  const thereOf = (
    matches: RouteMatches,
    taskStep: TaskStep | undefined,
    listedId: string | undefined,
  ): PlaceThere => ({
    historyTask: historyTaskOf(matches),
    taskStep,
    taskStands,
    columnStands,
    automationStands: (automationId: string) => !automations.deletedNow(automationId),
    agentOnNoTask,
    listed: (workspace: string) => workspaceOfSlug(tasks.workspaces, workspace)?.id === listedId,
  });

  const standsWith = (to: Place, listedId: string | undefined) => {
    const matches = matchesAt(router, to.address);
    const there = thereOf(matches, to.task, listedId);

    return routedStepStands(matches, searchOf(to.address), access, there);
  };

  const reachable = (to: Place) => standsWith(to, listedWorkspace);

  const standsIn = (to: Place, workspaceId: string) => {
    const workspace = stepWorkspaceOf(matchesAt(router, to.address), access, to.task);

    return (
      workspace !== undefined &&
      workspaceOfSlug(tasks.workspaces, workspace)?.id === workspaceId &&
      standsWith(to, workspaceId)
    );
  };

  return { reachable, standsIn, historyTaskOf };
}

export function stepRoutingOf(
  router: Pick<ReturnType<typeof useRouter>, "matchRoutes">,
  access: RouteAccess,
  place: Place,
): StepRouting {
  const matches = matchesAt(router, place.address);

  return { routed: routedPlaceOf(matches, access), params: placeParamsOf(matches) };
}

export function useStepRouting(): (place: Place) => StepRouting {
  const router = useRouter();
  const access = useRouteAccess();

  return (place) => stepRoutingOf(router, access, place);
}

export function useStepNames(input: {
  readonly access: RouteAccess;
  readonly tasks: Pick<
    TasksControl,
    "typedNames" | "activeTaskId" | "agents" | "pages" | "workspace"
  >;
  readonly rows: HistoryRows;
  readonly inbox: Pick<InboxRoute, "choiceOf">;
  readonly historyTaskOf: StepReach["historyTaskOf"];
  readonly personStanding: boolean;
  readonly subscribe: (listener: () => void) => () => void;
  readonly entries: () => readonly StepEntry[];
}): (to: Place) => StepTitle | undefined {
  const { access, tasks, rows, inbox, historyTaskOf, personStanding, entries } = input;
  const router = useRouter();

  const personListed = useSyncExternalStore(
    input.subscribe,
    () =>
      personStanding ||
      entries().some(
        (entry) => routedPlaceOf(matchesAt(router, entry.address), access) === ROUTED_PLACE.PERSON,
      ),
  );

  const members = useQuery(workspaceMembersQuery(personListed ? tasks.workspace?.id : undefined))
    .data?.members;

  const queryClient = useQueryClient();
  const links = usePlainLinkNames();

  const itemTitle = (itemId: string) => {
    const fed = queryClient.getQueryData(inboxItemsQuery().queryKey);
    const tasksItems = fed === undefined ? [] : Object.values(fed[INBOX_SCOPE_KIND.TASK]);
    const item = tasksItems.flat().find((each) => each.id === itemId);

    return item === undefined ? undefined : cardTitle(item.title, links);
  };

  const threadTitle = (agentId: string, root: string) => {
    const chat = queryClient.getQueryData(managerChatQuery(agentId).queryKey);
    const thread = queryClient.getQueryData(managerChatThreadQuery(agentId, root).queryKey);
    const said = chat?.messages.find((each) => each.id === root) ?? thread?.root;

    return said === undefined ? undefined : cardTitle(said.text, links);
  };

  const itemTask = (itemId: string) => {
    const chosen = inbox.choiceOf(itemId);

    return chosen === undefined ? undefined : choiceTask(chosen);
  };

  const routedNamed = (to: Place): NamedStep | undefined => {
    const matches = matchesAt(router, to.address);

    const naming = {
      historyTask: historyTaskOf(matches),
      itemTask,
      taskStep: to.task,
      managerStep: to.manager,
    };

    return stepPlaceOf(matches, access, to.task)?.named(
      placeParamsOf(matches),
      searchOf(to.address),
      naming,
    );
  };

  const { typedNames, activeTaskId, agents, pages } = tasks;
  const naming = { typedNames, activeTaskId, agents, pages, rows, itemTitle, threadTitle };

  return (to: Place) => liveStepTitle(routedNamed(to), titleOf(to), naming, members);
}
