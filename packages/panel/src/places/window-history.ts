import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  LINK_DESTINATION,
  type ReadLink,
  taskLinkStep,
  withTaskId,
} from "@repo/features/link-grammar";
import { PANEL_PATH } from "@repo/features/link-home";
import { agentOfTab } from "@repo/ui/tab-strip-model";
import { type HistoryLocation, type RouterHistory, useRouter } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AutomationsRoute } from "../automations-route.js";
import { useManagerStep } from "../desktop/manager-page-held.js";
import { type InboxRoute, useInboxMailThread } from "../inbox-route.js";
import { useRouteAccess } from "../route-gates.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useSteadyDoor, useSteadyDoors } from "../steady-door.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { isChangesTab, pushedPullRequest } from "../tasks/pushed-pull-request.js";
import { PULL_REQUEST_VIEW } from "../tasks/task-tab-model.js";
import type { MainTab } from "../tasks/use-main-tabs.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import type { InboxChoice, TasksControl } from "../tasks/use-tasks-tab.js";
import { useSurfaceOpen } from "../use-surface-open.js";
import type { VersionHistoryRoute } from "../version-history-route.js";
import type { HistoryRows } from "./history-rows.js";
import type { BackStep, StepsBehind } from "./narrow-backs.js";
import type { PlaceLeave } from "./place-leave.js";
import { type PlaceParams, placeParamsOf } from "./place-params.js";
import {
  ROUTED_PLACE,
  type RoutedPlace,
  routedPlaceOf,
  tabSurface,
  useWindowPlace,
} from "./routed-places.js";
import { useScreenSnapshots } from "./screen-snapshots.js";
import type { LinkStep, PanelStep, SideStep, TaskAt, TaskStep, ThreadsStep } from "./task-step.js";
import {
  type AwayStep,
  addressOf,
  awayFrom,
  type HistoryReading,
  isTaskPlace,
  type KnownSteps,
  type ListedSteps,
  MOUSE_BUTTON,
  matchesAt,
  nearest,
  type Place,
  pathOf,
  readingOf,
  recentAfter,
  routedPlace,
  STEP_WRITE,
  type StepEntry,
  type StepRouting,
  type StepTitle,
  type StepWrite,
  samePage,
  sameReading,
  sameStep,
  savedStepOf,
  stepRoutingOf,
  type Titled,
  taskPlace,
  useStepNames,
  useStepReach,
  visitWrite,
} from "./window-steps.js";

export interface RoutedStanding {
  readonly place: RoutedPlace;
  readonly address: string;
  readonly params: PlaceParams;
}

export function useRoutedStanding(): RoutedStanding | undefined {
  const { place, href, params } = useWindowPlace();

  return useMemo(
    () => (place === undefined ? undefined : { place, address: href, params }),
    [place, href, params],
  );
}

const STEPS_KEPT = 50;

const NO_LINK_ADDRESS = PANEL_PATH;

const PAST_BLOCKER = { ignoreBlocker: true } as const;

function choiceHolder(choice: InboxChoice): string | undefined {
  return "taskId" in choice ? choice.taskId : undefined;
}

export interface NavigationHistory {
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  steps: ListedSteps;
  onGoTo: (number: number) => void;
}

export interface RecentStep extends StepRouting {
  readonly place: Place;
  readonly standing: boolean;
  readonly title: StepTitle | undefined;
}

export interface RecentSteps {
  recent: () => readonly RecentStep[];
  standingStep: () => Place | undefined;
  onVisitStep: (to: Place) => void;
}

export interface WindowHistory extends NavigationHistory {
  onLeaveVersionHistory: () => void;
  away: AwayStep | undefined;
  onLeave: () => void;
}

export interface HistoryBehind {
  behind: StepsBehind;
}

export interface TaskVisits {
  onVisitTask: (at: TaskAt, step: LinkStep) => boolean;
  onOpenTask: (at: TaskAt, taskId: string) => boolean;
  onLandIn: (workspaceId: string) => boolean;
}

type StepsHeard = { readonly moved: false } | { readonly moved: true; readonly from: number };

interface StepRecord {
  readonly history: RouterHistory;
  readonly steps: Map<number, StepEntry>;
  standing: number;
  state: HistoryLocation["state"];
  known: KnownSteps;
  recent: readonly Place[];
  stood: readonly Place[];
  readonly listeners: Set<(heard: StepsHeard) => void>;
}

const records = new WeakMap<RouterHistory, StepRecord>();

function knownOf(record: StepRecord): KnownSteps {
  const entries = [...record.steps.values()].sort((one, other) => one.number - other.number);

  return { entries, at: entries.findIndex((entry) => entry.number === record.standing) };
}

function tell(record: StepRecord, heard: StepsHeard): void {
  record.known = knownOf(record);

  for (const listener of [...record.listeners]) listener(heard);
}

function stoodOn(record: StepRecord, place: Place): void {
  record.stood = recentAfter(record.stood, place, undefined);
}

function standAlone(record: StepRecord, location: HistoryLocation, number: number): void {
  const saved = savedStepOf(location);
  record.steps.clear();
  record.standing = saved?.index ?? number;

  if (saved !== undefined) {
    record.steps.set(saved.index, {
      number: saved.index,
      address: location.href,
      place: saved.place,
    });
    record.recent = recentAfter(record.recent, saved.place, undefined);
  }
}

function deltaOf(action: { readonly type: string; readonly index?: number }): number {
  if (action.type === "BACK") return -1;

  if (action.type === "FORWARD") return 1;

  return action.index ?? 0;
}

function hear(
  record: StepRecord,
  location: HistoryLocation,
  action: Parameters<Parameters<RouterHistory["subscribe"]>[0]>[0]["action"],
): void {
  const saved = savedStepOf(location);
  const from = record.standing;

  if (action.type === "PUSH" || action.type === "REPLACE") {
    record.state = location.state;
    const pushed = action.type === "PUSH";
    const number = saved?.index ?? (pushed ? from + 1 : from);

    if (pushed) {
      for (const known of record.steps.keys()) {
        if (known >= number || known <= number - STEPS_KEPT) record.steps.delete(known);
      }
    }

    record.standing = number;

    if (saved === undefined) {
      const step = { place: routedPlace(location.href), index: number };
      record.history.replace(location.href, { step }, PAST_BLOCKER);

      return;
    }

    const replaced = pushed ? undefined : record.steps.get(number)?.place;
    record.steps.set(number, { number, address: location.href, place: saved.place });
    record.recent = recentAfter(record.recent, saved.place, replaced);
    stoodOn(record, saved.place);
    tell(record, { moved: false });

    return;
  }

  if (location.state === record.state) return;
  record.state = location.state;
  const landed = from + deltaOf(action);

  if (saved !== undefined && (record.steps.has(saved.index) || saved.index === landed)) {
    record.standing = saved.index;
    record.steps.set(saved.index, {
      number: saved.index,
      address: location.href,
      place: saved.place,
    });
    record.recent = recentAfter(record.recent, saved.place, undefined);
  } else {
    standAlone(record, location, Number.isFinite(landed) ? landed : from);
  }

  tell(record, { moved: true, from });
}

function recordOf(history: RouterHistory): StepRecord {
  const kept = records.get(history);

  if (kept !== undefined) return kept;

  const record: StepRecord = {
    history,
    steps: new Map(),
    standing: 0,
    state: history.location.state,
    known: { entries: [], at: -1 },
    recent: [],
    stood: [],
    listeners: new Set(),
  };

  standAlone(record, history.location, 0);
  const first = standingStep(record);

  if (first !== undefined) stoodOn(record, first.place);
  record.known = knownOf(record);
  history.subscribe(({ location, action }) => hear(record, location, action));
  records.set(history, record);

  return record;
}

function listenTo(record: StepRecord, listener: (heard: StepsHeard) => void): () => void {
  record.listeners.add(listener);

  return () => record.listeners.delete(listener);
}

function standingStep(record: StepRecord): StepEntry | undefined {
  return record.steps.get(record.standing);
}

function writeStep(record: StepRecord, write: StepWrite): void {
  const pushes = write.kind === STEP_WRITE.PUSH && standingStep(record) !== undefined;
  const step = { place: write.place, index: pushes ? record.standing + 1 : record.standing };

  if (pushes) record.history.push(write.address, { step }, PAST_BLOCKER);
  else record.history.replace(write.address, { step }, PAST_BLOCKER);
}

function numberAt(known: KnownSteps, at: number | undefined): number | undefined {
  return at === undefined ? undefined : known.entries[at]?.number;
}

function afterWrite(record: StepRecord, write: StepWrite): KnownSteps {
  const { entries, at } = record.known;
  const standing = entries[at];
  const number = standing === undefined ? record.standing : standing.number;
  const pushes = write.kind === STEP_WRITE.PUSH && standing !== undefined;

  const entry: StepEntry = {
    number: pushes ? number + 1 : number,
    address: write.address,
    place: write.place,
  };

  if (!pushes) return { entries: at < 0 ? [entry] : entries.with(at, entry), at: Math.max(at, 0) };

  const kept = [...entries.slice(0, at + 1), entry].filter(
    (each) => each.number > entry.number - STEPS_KEPT,
  );

  return { entries: kept, at: kept.length - 1 };
}

interface RevealArrival {
  readonly ask: number;
  readonly number: number;
}

function revealSettled(
  write: StepWrite | undefined,
  known: KnownSteps,
  revealing: number | undefined,
  arrival: RevealArrival | undefined,
): StepWrite | undefined {
  const standing = known.entries[known.at];
  const was = standing?.place.manager;
  const next = write?.place.manager;

  if (
    write?.kind !== STEP_WRITE.PUSH ||
    revealing === undefined ||
    revealing !== arrival?.ask ||
    standing?.number !== arrival.number ||
    was === undefined ||
    next?.threads === undefined ||
    was.view !== next.view ||
    !samePage(standing.place, write.place)
  ) {
    return write;
  }

  return { kind: STEP_WRITE.REPLACE, address: write.address, place: write.place };
}

function useWindowSteps(input: {
  record: StepRecord;
  place: Place | undefined;
  address: string;
  reachable: (place: Place) => boolean;
  named: (place: Place) => StepTitle | undefined;
  stand: (place: Place) => void;
  placeLeave: Pick<PlaceLeave, "along" | "pass" | "arrive">;
  opened: number;
  onTaskRoute: (address: string) => boolean;
  samePlace: (one: Place, other: Place) => boolean;
  revealing: number | undefined;
}): NavigationHistory & {
  backTo: (place: Place) => boolean;
  upTo: (place: Place, stand: () => void) => void;
  stepBack: () => boolean;
  away: AwayStep | undefined;
  stepAway: () => boolean;
  visit: (to: Place, pushOnly?: boolean) => boolean;
  recent: () => readonly Place[];
  standingPlace: () => Place | undefined;
  visitStep: (to: Place) => void;
} {
  const { record, place, address, reachable, named, placeLeave, opened, onTaskRoute } = input;
  const { samePlace, revealing } = input;

  const now = {
    place,
    reachable,
    stand: input.stand,
    placeLeave,
    opened,
    onTaskRoute,
    revealing,
  };

  const latest = useRef(now);

  useLayoutEffect(() => {
    latest.current = now;
  });
  const wentUp = useRef<Place | undefined>(undefined);
  const openedWritten = useRef(opened);
  const revealArrival = useRef<RevealArrival | undefined>(undefined);
  const started = useRef(false);
  const drawn = useRef<HistoryReading | undefined>(undefined);
  const visited = useRef<{ place: Place | undefined; address: string } | undefined>(undefined);

  const subscribe = useCallback(
    (listener: () => void) => listenTo(record, () => listener()),
    [record],
  );

  const reading = useSyncExternalStore(subscribe, () => {
    const known = record.known;
    const moved = visited.current?.place !== place || visited.current?.address !== address;
    const writes = place !== undefined && moved && (started.current || known.at < 0);
    const opens = opened !== openedWritten.current;

    const write = writes
      ? revealSettled(
          visitWrite(known, place, address, wentUp.current, opens, onTaskRoute),
          known,
          revealing,
          revealArrival.current,
        )
      : undefined;

    const next = readingOf(
      write === undefined ? known : afterWrite(record, write),
      reachable,
      named,
      samePlace,
    );

    if (drawn.current === undefined || !sameReading(drawn.current, next)) drawn.current = next;

    return drawn.current;
  });

  const wrote = useCallback(
    (write: StepWrite) => {
      started.current = true;
      openedWritten.current = latest.current.opened;
      const { revealing: asked } = latest.current;

      const pushes = write.kind === STEP_WRITE.PUSH && standingStep(record) !== undefined;
      const number = pushes ? record.standing + 1 : record.standing;

      if (asked !== undefined && asked !== revealArrival.current?.ask) {
        revealArrival.current = { ask: asked, number };
      } else if (pushes) revealArrival.current = undefined;

      writeStep(record, write);
    },
    [record],
  );

  useEffect(() => {
    visited.current = { place, address };
    const up = wentUp.current;
    wentUp.current = undefined;

    if (place === undefined) return;
    const loaded = standingStep(record);

    if (!started.current && loaded !== undefined) {
      started.current = true;

      if (latest.current.reachable(loaded.place)) latest.current.stand(loaded.place);

      return;
    }

    if (!isTaskPlace(place) && place.address !== record.history.location.href) return;
    const opens = latest.current.opened !== openedWritten.current;

    const write = revealSettled(
      visitWrite(record.known, place, address, up, opens, latest.current.onTaskRoute),
      record.known,
      latest.current.revealing,
      revealArrival.current,
    );

    if (write !== undefined) wrote(write);
  }, [record, place, address, wrote]);

  const returning = useRef<number | undefined>(undefined);

  const along = useCallback(
    (delta: number, to: StepEntry) => latest.current.placeLeave.along(delta, pathOf(to.address)),
    [],
  );

  useEffect(
    () =>
      listenTo(record, (heard) => {
        if (!heard.moved) {
          started.current = true;

          return;
        }

        if (!started.current) return;
        const known = record.known;
        const landed = known.entries[known.at];
        const { reachable: canReach, stand, place: here } = latest.current;

        if (landed === undefined) {
          if (here !== undefined && here.address === record.history.location.href) {
            wrote({ kind: STEP_WRITE.PUSH, address: here.address, place: here });
          }

          return;
        }

        const returned = returning.current === landed.number;
        returning.current = undefined;

        if (returned) return;

        if (canReach(landed.place)) {
          stoodOn(record, landed.place);
          stand(landed.place);

          return;
        }

        const at = nearest(known, heard.from < landed.number ? 1 : -1, canReach);
        const target = at === undefined ? undefined : known.entries[at];
        const was = record.steps.get(heard.from);
        const { pass } = latest.current.placeLeave;

        if (target !== undefined) pass(() => along(target.number - landed.number, target));
        else if (was !== undefined) {
          returning.current = was.number;
          pass(() => along(was.number - landed.number, was));
        } else if (here !== undefined) {
          wrote({ kind: STEP_WRITE.PUSH, address: here.address, place: here });
        }
      }),
    [record, wrote, along],
  );

  const goTo = useCallback(
    (number: number | undefined): boolean => {
      const target = number === undefined ? undefined : record.steps.get(number);

      if (target === undefined || !latest.current.reachable(target.place)) return false;
      along(target.number - record.standing, target);

      return true;
    },
    [record, along],
  );

  const step = useCallback(
    (by: -1 | 1): boolean =>
      goTo(numberAt(record.known, nearest(record.known, by, latest.current.reachable))),
    [record, goTo],
  );

  const visit = (to: Place, pushOnly = false): boolean => {
    if (standingStep(record) === undefined) return false;
    const opens = latest.current.opened !== openedWritten.current;

    const write = visitWrite(
      record.known,
      to,
      to.address,
      undefined,
      opens,
      latest.current.onTaskRoute,
    );

    if (pushOnly && write?.kind !== STEP_WRITE.PUSH) return false;

    if (write !== undefined) wrote(write);

    return true;
  };

  const backTo = (to: Place): boolean => {
    const known = record.known;
    const at = nearest(known, -1, latest.current.reachable);

    if (at === undefined || !sameStep(known.entries[at]?.place, to)) return false;
    step(-1);

    return true;
  };

  const upTo = (to: Place, stand: () => void) => {
    const here = latest.current.place;

    if (here === undefined || !samePage(here, to) || sameStep(here, to)) {
      stand();

      return;
    }

    if (backTo(to)) return;
    wentUp.current = to;
    stand();
  };

  const visitStep = (to: Place) => {
    const { placeLeave: leave, stand } = latest.current;
    leave.arrive(
      () => {
        const pushes = standingStep(record) !== undefined;
        const step = { place: to, index: pushes ? record.standing + 1 : record.standing };

        if (pushes) record.history.push(to.address, { step });
        else record.history.replace(to.address, { step });
      },
      () => stand(to),
    );
  };

  return {
    canGoBack: reading.canGoBack,
    canGoForward: reading.canGoForward,
    onBack: useCallback(() => step(-1), [step]),
    onForward: useCallback(() => step(1), [step]),
    steps: reading.steps,
    onGoTo: goTo,
    backTo,
    upTo,
    stepBack: () => step(-1),
    away: reading.away,
    stepAway: () =>
      goTo(numberAt(record.known, awayFrom(record.known, latest.current.reachable, samePlace))),
    visit,
    recent: () => record.recent.filter((each) => latest.current.reachable(each)),
    standingPlace: () => standingStep(record)?.place,
    visitStep,
  };
}

export function useWindowHistory(input: {
  known: boolean;
  link: ReadLink | undefined;
  title?: StepTitle | undefined;
  routed: RoutedStanding | undefined;
  automations: Pick<AutomationsRoute, "deletedNow">;
  versionHistory: Pick<VersionHistoryRoute, "onClose">;
  inbox: Pick<InboxRoute, "open" | "chosen" | "choiceOf" | "onOpen">;
  room: ShellRoom;
  rows: HistoryRows;
  tasks: Pick<
    TasksControl,
    | "boundFor"
    | "typedNames"
    | "listFailed"
    | "taskView"
    | "onLeaveTask"
    | "onGoHome"
    | "history"
    | "signedIn"
    | "workspace"
    | "placeLeave"
    | "sidePanel"
    | "mainTabs"
    | "activeTaskId"
    | "hostTaskId"
    | "agents"
    | "pages"
    | "workspaces"
    | "agentsCarried"
    | "agentThreads"
    | "managerPages"
    | "messageReveal"
    | "onStepIn"
  >;
}): WindowHistory & TaskVisits & HistoryBehind & RecentSteps {
  const { tasks, rows } = input;
  const routed = input.routed?.place === ROUTED_PLACE.TASK ? undefined : input.routed;
  const narrow = input.room === SHELL_ROOM.NARROW;
  const { boundFor } = tasks;
  const historyOpen = tasks.history.open;
  const inboxOpen = input.inbox.open;
  const inboxChosen = input.inbox.chosen;
  const besideFeed = tasks.sidePanel.besideFeed;
  const panelOpen = tasks.sidePanel.open;
  const panelTab = panelOpen ? tasks.sidePanel.tab : undefined;
  const pushed = narrow ? pushedPullRequest(tasks.sidePanel) : undefined;
  const pushedView = pushed?.view;
  const pushedFile = pushed?.file;
  const stripsKnown = boundFor !== undefined && tasks.hostTaskId === boundFor;
  const columnKnown = stripsKnown && tasks.mainTabs.openAgents !== undefined;
  const columnTab = columnKnown ? tasks.mainTabs.tab : undefined;
  const columnAgent = agentOfTab(columnTab);

  const threadsShown =
    columnAgent === undefined || boundFor === undefined
      ? undefined
      : tasks.agentThreads.shown(boundFor, columnAgent);

  const threadsOpen = threadsShown !== undefined;
  const threadsItem = threadsShown?.itemId;
  const sideTab = stripsKnown && !narrow ? panelTab : undefined;
  const sideHeld = panelTab ?? null;
  const taskSide = stripsKnown && !narrow ? sideHeld : undefined;
  const access = useRouteAccess();
  const router = useRouter();
  const { automations, inbox } = input;

  const agentShown = routed?.place === ROUTED_PLACE.AGENT ? routed.params.agentId : undefined;

  const managerMail = useInboxMailThread(agentShown).thread;
  const heldStep = useManagerStep(tasks.managerPages, agentShown, managerMail, narrow);
  const listedAgents = useTaskListCollections().agents;

  const managerStep =
    agentShown !== undefined && listedAgents.get(agentShown)?.kind === AGENT_KIND.MANAGER
      ? heldStep
      : undefined;

  const { reachable, workspaceOf, historyTaskOf } = useStepReach({
    access,
    tasks,
    rows,
    columnSeen: columnKnown && !inboxOpen && !historyOpen,
    automations,
  });

  const routedAddress = routed?.address;

  const taskAhead =
    (input.routed === undefined || input.routed.place === ROUTED_PLACE.TASK) &&
    tasks.taskView.taskId !== undefined &&
    tasks.taskView.taskId !== boundFor;

  const known = input.known;
  const [linked, setLinked] = useState<{ readonly taskId: string; readonly address: string }>();
  const openNow = tasks.hostTaskId;

  const linkedStands =
    linked !== undefined &&
    linked.taskId === boundFor &&
    (openNow !== boundFor || input.link === undefined);

  const taskAddress = useMemo(() => {
    if (linkedStands) return linked.address;

    if (input.link !== undefined) return addressOf(input.link);
    const task = boundFor === undefined ? undefined : rows.task(boundFor);

    const home =
      task === undefined
        ? tasks.workspace
        : tasks.workspaces.find((each) => each.id === task.workspaceId);

    const workspace = home?.slug ?? home?.id ?? task?.workspaceId;

    if (boundFor === undefined || workspace === undefined) return undefined;
    const taskId = task === undefined ? boundFor : taskLinkStep(task);

    return addressOf({ workspace, place: { kind: LINK_DESTINATION.TASK, taskId } });
  }, [linkedStands, linked, input.link, rows, tasks.workspace, tasks.workspaces, boundFor]);

  const linkedDone = linked !== undefined && !linkedStands;
  useEffect(() => {
    if (linkedDone) setLinked(undefined);
  }, [linkedDone]);
  const titleLabel = input.title?.label;
  const titleDetail = input.title?.detail;
  const titleColumn = input.title?.panes?.column;
  const titleSide = input.title?.panes?.side;

  const unknownWorkspace =
    routed?.place === ROUTED_PLACE.UNKNOWN_WORKSPACE && routedAddress !== undefined;

  const homeBound =
    routed?.place === ROUTED_PLACE.HOME && routedAddress !== undefined && boundFor !== undefined;

  const untitled = useMemo((): Place | undefined => {
    if (!known || unknownWorkspace) return undefined;

    if (homeBound) return undefined;

    if (routedAddress !== undefined) {
      const side = inboxOpen && (inboxChosen !== undefined || besideFeed) ? sideHeld : undefined;

      const here =
        managerStep === undefined
          ? routedPlace(routedAddress)
          : { ...routedPlace(routedAddress), manager: managerStep };

      return side === undefined ? here : { ...here, side };
    }

    if (linkedStands && openNow !== boundFor) return undefined;

    if (taskAhead || boundFor === undefined || taskAddress === undefined) return undefined;

    return taskPlace(taskAddress, {
      taskId: boundFor,
      panel: narrow
        ? { open: panelOpen, tab: panelTab, pushed: pushedView, file: pushedFile }
        : undefined,
      column: columnTab,
      threads:
        threadsOpen && columnAgent !== undefined
          ? { agentId: columnAgent, itemId: threadsItem }
          : undefined,
      side: taskSide,
    });
  }, [
    known,
    unknownWorkspace,
    homeBound,
    taskAhead,
    taskAddress,
    routedAddress,
    narrow,
    boundFor,
    panelOpen,
    panelTab,
    pushedView,
    pushedFile,
    columnTab,
    columnAgent,
    threadsOpen,
    threadsItem,
    taskSide,
    sideHeld,
    inboxOpen,
    inboxChosen,
    besideFeed,
    managerStep,
    linkedStands,
    openNow,
  ]);

  const routedHistory =
    routed === undefined ? undefined : historyTaskOf(matchesAt(router, routed.address));

  useSurfaceOpen(
    useMemo(() => {
      const beside =
        sideTab === undefined || boundFor === undefined
          ? undefined
          : tabSurface(boundFor, sideTab, true);

      const besideRouted =
        routed?.place === ROUTED_PLACE.INBOX && beside !== undefined ? [beside] : [];

      const shown = { historyTask: routedHistory, taskStep: untitled?.task, columnKnown };

      return untitled !== undefined && !isTaskPlace(untitled) && routed !== undefined
        ? [...routed.place.surfaces(routed.params, shown), ...besideRouted]
        : ROUTED_PLACE.TASK.surfaces({}, shown);
    }, [untitled, columnKnown, sideTab, boundFor, routed, routedHistory]),
    input.room,
  );

  const place = useMemo((): Titled | undefined => {
    if (untitled === undefined || titleLabel === undefined) return untitled;
    const label = { label: titleLabel, detail: titleDetail };
    const panes = { column: titleColumn, side: titleSide };
    const unnamed = titleColumn === undefined && titleSide === undefined;

    return { ...untitled, title: unnamed ? label : { ...label, panes } };
  }, [untitled, titleLabel, titleDetail, titleColumn, titleSide]);

  const [feedAsked, setFeedAsked] = useState<SidePanelTab | undefined>(undefined);
  const chooseBesideFeed = tasks.sidePanel.onChoose;
  useEffect(() => {
    if (feedAsked === undefined || !besideFeed) return;
    setFeedAsked(undefined);
    chooseBesideFeed(feedAsked);
  }, [feedAsked, besideFeed, chooseBesideFeed]);

  const stand = (to: Place) => {
    setFeedAsked(undefined);
    const home = workspaceOf(to);

    if (home !== undefined && home !== tasks.workspace?.id) tasks.onStepIn(home, to);

    if (isTaskPlace(to)) {
      goToTask(to.task);

      return;
    }

    const matches = matchesAt(router, to.address);

    if (routedPlaceOf(matches, access)?.overThePlan !== true) return;
    const { itemId, agentId } = placeParamsOf(matches);

    if (agentId !== undefined && to.manager !== undefined) {
      tasks.managerPages.of(agentId).stand(to.manager);
    }

    const chosen = itemId === undefined ? undefined : inbox.choiceOf(itemId);
    const holder = chosen === undefined ? undefined : choiceHolder(chosen);

    if (holder === undefined && itemId === undefined && to.side != null) {
      if (tasks.sidePanel.besideFeed) tasks.sidePanel.onChoose(to.side);
      else setFeedAsked(to.side);

      return;
    }

    standSide(holder, itemId, to.side);
  };

  const goToTask = (to: TaskStep) => {
    if (to.column !== undefined) {
      tasks.mainTabs.onShow(to.taskId, to.column);
      standThreads(to.taskId, to.column, to.threads);
    }

    if (to.panel !== undefined) standPanel(to.taskId, to.panel);
    else standSide(to.taskId, to.taskId, to.side);
  };

  const standThreads = (taskId: string, column: MainTab, threads: ThreadsStep | undefined) => {
    const agentId = agentOfTab(column);

    if (agentId === undefined) return;

    if (threads?.agentId === agentId) tasks.agentThreads.onOpen(taskId, agentId, threads.itemId);
    else tasks.agentThreads.onClose(taskId, agentId);
  };

  const standSide = (holder: string | undefined, stop: string | undefined, side: SideStep) => {
    if (side === null) {
      if (stop === tasks.sidePanel.stop) tasks.sidePanel.onSetOpen(false);
    } else if (side !== undefined && holder !== undefined) tasks.sidePanel.onShow(holder, side);
  };

  const standPanel = (taskId: string, panel: PanelStep) => {
    const { sidePanel } = tasks;

    if (panel.open && isChangesTab(panel.tab)) {
      sidePanel.onPullRequestView(
        panel.tab,
        panel.pushed ?? PULL_REQUEST_VIEW.CONVERSATION,
        panel.file,
      );
    }

    if (panel.open && panel.tab !== undefined) sidePanel.onShow(taskId, panel.tab);
    else if (taskId === sidePanel.stop) sidePanel.onSetOpen(panel.open);
  };

  const record = recordOf(router.history);

  const subscribeSteps = useCallback(
    (listener: () => void) => listenTo(record, () => listener()),
    [record],
  );

  const named = useStepNames({
    access,
    tasks,
    rows,
    inbox,
    historyTaskOf,
    personStanding: routed?.place === ROUTED_PLACE.PERSON,
    subscribe: subscribeSteps,
    entries: () => record.known.entries,
  });

  const onTaskRoute = useCallback(
    (address: string) => routedPlaceOf(matchesAt(router, address), access) === ROUTED_PLACE.TASK,
    [router, access],
  );

  const samePlace = useCallback(
    (one: Place, other: Place) => {
      const onSettings = (to: Place) =>
        routedPlaceOf(matchesAt(router, to.address), access) === ROUTED_PLACE.SETTINGS;

      return samePage(one, other) || (onSettings(one) && onSettings(other));
    },
    [router, access],
  );

  useScreenSnapshots({
    place: untitled,
    routed: routed?.place,
    reachable,
  });

  const { backTo, upTo, stepBack, stepAway, visit, recent, standingPlace, visitStep, ...history } =
    useWindowSteps({
      record,
      place,
      address: routedAddress ?? taskAddress ?? NO_LINK_ADDRESS,
      reachable,
      named,
      stand,
      placeLeave: tasks.placeLeave,
      opened: tasks.sidePanel.opened,
      onTaskRoute,
      samePlace,
      revealing:
        agentShown !== undefined && tasks.messageReveal?.agentId === agentShown
          ? tasks.messageReveal.ask
          : undefined,
    });

  const placeOf = (to: BackStep): Place => {
    if ("task" in to) return taskPlace(taskAddress ?? NO_LINK_ADDRESS, to.task);

    return { ...routedPlace(to.address), side: to.side, manager: to.manager };
  };

  const { versionHistory } = input;

  const recentSteps = useSteadyDoor(() => {
    const standingNow = standingPlace();

    return recent().map((place) => ({
      ...stepRoutingOf(router, access, place),
      place,
      standing: place === standingNow,
      title: named(place),
    }));
  });

  const behindTo = useSteadyDoor((to: BackStep) => backTo(placeOf(to)));
  const behindUpTo = useSteadyDoor((to: BackStep, stand: () => void) => upTo(placeOf(to), stand));
  const behindStep = useSteadyDoor(stepBack);

  return useSteadyDoors({
    ...history,
    recent: recentSteps,
    standingStep: useSteadyDoor(standingPlace),
    onVisitStep: visitStep,
    onLeaveVersionHistory: () => {
      const task =
        boundFor === undefined
          ? undefined
          : taskPlace(taskAddress ?? NO_LINK_ADDRESS, { taskId: boundFor });

      if (task !== undefined && backTo(task)) return;
      versionHistory.onClose();
    },
    onLeave: () => {
      if (!stepAway()) tasks.onGoHome();
    },
    onVisitTask: (at: TaskAt, step: LinkStep) => {
      const { side } = step;

      const panelLink =
        narrow && side?.link !== undefined ? withTaskId(side.link, at.task) : undefined;

      const place = panelLink ?? { kind: LINK_DESTINATION.TASK, taskId: at.task };
      const address = addressOf({ workspace: at.workspace, place });

      const wrote = visit(
        taskPlace(address, {
          taskId: step.taskId,
          column: step.column,
          panel: narrow && side !== undefined ? { open: true, tab: side.tab } : undefined,
          side: narrow ? undefined : side?.tab,
        }),
      );

      if (wrote) setLinked({ taskId: step.taskId, address });

      return wrote;
    },
    onOpenTask: (at: TaskAt, taskId: string) => {
      const address = addressOf({
        workspace: at.workspace,
        place: { kind: LINK_DESTINATION.TASK, taskId: at.task },
      });

      return visit(taskPlace(address, { taskId }), true);
    },
    behind: {
      backTo: behindTo,
      upTo: behindUpTo,
      stepBack: behindStep,
    },
    onLandIn: (workspaceId: string) => {
      const last = record.stood.find(
        (each) => workspaceOf(each) === workspaceId && reachable(each),
      );

      if (last !== undefined) visitStep(last);

      return last !== undefined;
    },
  });
}

export function useHistoryMouseButtons(history: NavigationHistory): void {
  const { onBack, onForward } = history;
  useEffect(() => {
    const handleUp = (event: MouseEvent) => {
      if (event.button !== MOUSE_BUTTON.BACK && event.button !== MOUSE_BUTTON.FORWARD) return;
      event.preventDefault();

      if (event.button === MOUSE_BUTTON.BACK) onBack();
      else onForward();
    };

    window.addEventListener("mouseup", handleUp);

    return () => window.removeEventListener("mouseup", handleUp);
  }, [onBack, onForward]);
}
