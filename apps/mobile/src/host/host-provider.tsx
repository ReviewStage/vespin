// host-provider.tsx -- the host started as the app mounts, its document followed into the Query client every screen reads.

import type { AppBridge } from "@repo/host/bridge";
import type { ActPortClient } from "@repo/host/contract";
import type { InboxRowsSource } from "@repo/host/inbox-rows";
import type { TaskListCollections } from "@repo/host/task-list-following";
import type { TaskListRowsSource } from "@repo/host/task-list-kept-rows";
import { listenToRow } from "@repo/host/task-list-row-readers";
import type { Collection } from "@tanstack/react-db";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Effect } from "effect";
import Constants from "expo-constants";
import { useIsFocused } from "expo-router";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AppState } from "react-native";
import { crashReportsErrorReporting, reportHostFailure } from "../crash-reports.js";
import {
  hearLaunchPhases,
  LAUNCH_PHASE,
  launchPhaseMs,
  noteHostStarting,
  noteHostStood,
  noteLaunchPhase,
} from "../launch-phases.js";
import { HostFailedScreen } from "../screens/host-failed.js";
import { releaseSplashAfterFrame, releaseSplashForLanding } from "../splash.js";
import { type FollowedAppStateInto, followAppStateInto } from "./app-state-query.js";
import { busyAccountAnswer, busyAccountAt } from "./busy-account-server.js";
import { deviceSeams, hostStateRoot, onNetworkChanged } from "./device-seams.js";
import {
  launchBusyAccount,
  launchBusyAccountOrigin,
  launchDescriptionDiagram,
  launchDueReminder,
  launchFixtureProfile,
  launchInboxFeed,
  launchInboxOff,
  launchLandManagerChat,
  launchLandRows,
  launchLandThreads,
  launchLongLists,
  launchMachineAsk,
  launchMediaOrigin,
  launchRefusesWrites,
  launchResetCredits,
  launchSetupOwed,
  launchStreamTurn,
  launchStubsAuthServer,
  launchUpdateNeeded,
} from "./launch-arguments.js";
import {
  type HostFollow,
  type MobileHostStartOptions,
  type StandingMobileHost,
  startMobileHost,
} from "./mobile-runtime.js";
import { followQueryLifecycle } from "./query-lifecycle.js";
import { type StubAnswer, standStubAuthServer, stubAuthSession } from "./stub-auth-server.js";

/** The version a build that names none reports, which no shipped build is. */
const UNVERSIONED = "0.0.0";

/** The app's version, as the host and the share sheet name it to the service. */
export const APP_VERSION = Constants.expoConfig?.version ?? UNVERSIONED;

/** How a screen counts a moment of the panel's surface vocabulary, such as a surface opened, through the host's bridge. */
export type HostCount = AppBridge["recordSurfaceEvent"];

/** Where the host's start stands: not yet answered, standing with its document in a client and its task list in collections, its act port, and its counts, or failed. */
type Standing =
  | {
      readonly client: QueryClient;
      readonly taskList: TaskListCollections;
      readonly acts: ActPortClient;
      readonly follow: HostFollow;
      readonly count: HostCount;
      readonly inboxRows: InboxRowsSource;
      readonly taskListRows: TaskListRowsSource;
    }
  | { readonly failed: true };

/** The act port the screens act through, once the host stands. */
const HostActs = createContext<ActPortClient | undefined>(undefined);

/** The follows a screen holds open on the host, once it stands. */
const HostFollows = createContext<HostFollow | undefined>(undefined);

/** The counts a screen sends through the host, once it stands. */
const HostCounts = createContext<HostCount | undefined>(undefined);

/** The task list's collections, fed from the document the client holds, once the host stands. */
const TaskListCollectionsContext = createContext<TaskListCollections | undefined>(undefined);

/** The pool's Inbox kind, which the screens read where its items are kept on disk, once the host stands. */
const InboxRowsContext = createContext<InboxRowsSource | undefined>(undefined);

/** The task list's kept kinds, which the screens read where its plans and agents are kept on disk, once the host stands. */
const TaskListRowsContext = createContext<TaskListRowsSource | undefined>(undefined);

/** The task list's kept kinds, for a live query over its kept plans and agents, for a screen drawn under `HostProvider`. */
export function useTaskListRowsSource(): TaskListRowsSource {
  const source = useContext(TaskListRowsContext);

  if (source === undefined)
    throw new Error("A screen read the task list outside the host's provider.");

  return source;
}

/** The pool's Inbox kind, for a live query over its kept items, for a screen drawn under `HostProvider`. */
export function useInboxRowsSource(): InboxRowsSource {
  const source = useContext(InboxRowsContext);

  if (source === undefined) throw new Error("A screen read the Inbox outside the host's provider.");

  return source;
}

/** The host's act port, for a screen drawn under `HostProvider`. */
export function useHostActs(): ActPortClient {
  const acts = useContext(HostActs);

  if (acts === undefined) throw new Error("A screen acted outside the host's provider.");

  return acts;
}

/** How a screen drawn under `HostProvider` holds a follow open on the host, such as a transcript's, until it lets it go. */
export function useHostFollow(): HostFollow {
  const follow = useContext(HostFollows);

  if (follow === undefined) throw new Error("A screen followed outside the host's provider.");

  return follow;
}

/** How a screen drawn under `HostProvider` counts a moment through the host (`surface-open.ts`). */
export function useHostCount(): HostCount {
  const count = useContext(HostCounts);

  if (count === undefined) throw new Error("A screen counted outside the host's provider.");

  return count;
}

/** The task list's collections, for a live query over its tasks or agents, for a screen drawn under `HostProvider`. */
export function useTaskListCollections(): TaskListCollections {
  const collections = useContext(TaskListCollectionsContext);

  if (collections === undefined) {
    throw new Error("A screen read the task list outside the host's provider.");
  }

  return collections;
}

/** No rows: what a read naming no key, or none the collection holds, answers before any is read. */
const NO_ROWS: readonly never[] = [];

/** Nothing to listen for: what a read with no key subscribes with. */
const LISTEN_TO_NOTHING = (): (() => void) => () => {};

/**
 * The row `key` names in one of the task list's collections (`.get(key)`),
 * drawn again only when that row moves, as the collection's one listener
 * tells it (`listenToRow`), and the same object until it does;
 * none where the collection holds no such row, or no key is given.
 */
export function useTaskListRow<Row extends object>(
  collection: Collection<Row, string>,
  key: string | undefined,
): Row | undefined {
  const subscribe = useCallback(
    (heard: () => void) => {
      if (key === undefined) return LISTEN_TO_NOTHING();

      return listenToRow(collection, key, heard);
    },
    [collection, key],
  );

  return useSyncExternalStore(subscribe, () =>
    key === undefined ? undefined : collection.get(key),
  );
}

/**
 * Whether one of the task list's collections holds any row, drawn again only
 * as that answer changes, with no query built over its rows.
 */
export function useTaskListHoldsAny<Row extends object>(
  collection: Collection<Row, string>,
): boolean {
  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = collection.subscribeChanges(heard, { includeInitialState: false });

      return () => subscription.unsubscribe();
    },
    [collection],
  );

  return useSyncExternalStore(subscribe, () => collection.size > 0);
}

/**
 * The rows `keys` name in one of the task list's collections (`.get(key)`),
 * in the keys' order, a key it holds no row for left out, drawn again only
 * when one of those rows moves, and the same array until one does or the
 * keys change. Note that it reads no other row, so a list that needs a few
 * of the account's thousands of tasks, such as the Inbox's holders, is
 * neither read whole nor drawn again as any other task moves.
 */
export function useTaskListRowsOf<Row extends object>(
  collection: Collection<Row, string>,
  keys: readonly string[],
): readonly Row[] {
  const held = useRef<readonly Row[]>(NO_ROWS);

  const subscribe = useCallback(
    (heard: () => void) => {
      const stops = [...new Set(keys)].map((key) => listenToRow(collection, key, heard));

      return () => {
        for (const stop of stops) stop();
      };
    },
    [collection, keys],
  );

  // Note that the rows read are the very array read last while each is the very row it held, as `useSyncExternalStore` asks of a snapshot.
  return useSyncExternalStore(subscribe, () => {
    const rows = keys.flatMap((key) => {
      const row = collection.get(key);

      return row === undefined ? [] : [row];
    });

    const last = held.current;

    if (rows.length === last.length && rows.every((row, at) => row === last[at])) return last;
    held.current = rows;

    return rows;
  });
}

/** How long the launch's settled read waits on an idle moment at most, so a thread kept busy still begins it. */
const LAUNCH_SETTLED_IDLE_MS = 2000;

/** Whether this launch's Inbox has first drawn and its account gate opened, so the work it deferred may begin. */
function launchDrawn(): boolean {
  return (
    launchPhaseMs(LAUNCH_PHASE.INBOX) !== undefined &&
    launchPhaseMs(LAUNCH_PHASE.GATE_OPEN) !== undefined
  );
}

/** Whether this launch has settled (`useLaunchSettled`), once said for every reader. */
const LAUNCH_SETTLED = { settled: false, waiting: false, hearers: new Set<() => void>() };

/** Says the launch settled, once its Inbox has drawn and its gate opened and the JS thread is next idle, to every reader at once. */
function settleWhenDrawn(): void {
  if (LAUNCH_SETTLED.settled || LAUNCH_SETTLED.waiting || !launchDrawn()) return;
  LAUNCH_SETTLED.waiting = true;

  requestIdleCallback(
    () => {
      LAUNCH_SETTLED.settled = true;

      for (const heard of LAUNCH_SETTLED.hearers) heard();
    },
    { timeout: LAUNCH_SETTLED_IDLE_MS },
  );
}

/** Hears the launch settling, until the returned stop is called. */
function hearLaunchSettled(heard: () => void): () => void {
  LAUNCH_SETTLED.hearers.add(heard);
  const stopPhases = hearLaunchPhases(settleWhenDrawn);
  settleWhenDrawn();

  return () => {
    LAUNCH_SETTLED.hearers.delete(heard);
    stopPhases();
  };
}

/**
 * Whether this launch has settled: its Inbox first drawn, its account gate
 * opened, and the JS thread then idle (or `LAUNCH_SETTLED_IDLE_MS` gone), as
 * Slack reads its other channels from its local store once the first one
 * stands, so a tab first brought forward finds them read. Note that a
 * launch that never reaches either phase, as one signed out, never
 * settles, leaving each tab to begin as it comes in front.
 */
export function useLaunchSettled(): boolean {
  return useSyncExternalStore(hearLaunchSettled, () => LAUNCH_SETTLED.settled);
}

/**
 * Whether a place reads the task list whole: once the launch has settled
 * (`useLaunchSettled`) or the tab it stands on has come in front, and from
 * then on, so a first visit draws the kept rows already read rather than
 * saying it is reading. Note that every tab mounts at launch, so
 * a tab standing behind that read the list whole took each of an account's
 * thousands of rows through its sorted reads as they landed, and a first
 * read of all of them as they were drawn, both on the JS thread the Inbox
 * draws on in the launch's first seconds; behind, it reads nothing until
 * the launch has settled or it is first brought forward. A read begun holds every row in its first
 * render, and stays, so a page pushed over the tab, or the tab left, never
 * drops what it read only to read it again. Note that the tab's coming in
 * front is read deferred (`useDeferredValue`), because a read's first render
 * builds its live queries over every row, about 0.3 s of JS at a busy
 * account's size, and inside the tap's own commit it held the tab's switch
 * that long: the tab now commits at once, saying it is reading, and React
 * renders the read right after. The launch settling is read deferred too,
 * so its first render gives way to a tap.
 */
export function useWholeListRead(): boolean {
  const inFront = useDeferredValue(useIsFocused());
  const settled = useDeferredValue(useLaunchSettled());
  const [begun, begin] = useState(false);
  const reading = begun || inFront || settled;

  useEffect(() => {
    if (reading) begin(true);
  }, [reading]);

  return reading;
}

/** The busy account the stub answers as, where the launch asks for one: by the rig's process on the Mac where the launch names its origin, and in the app otherwise; none for any other stubbed launch. */
function busyAccountStub(): StubAnswer | undefined {
  if (!launchBusyAccount()) return undefined;
  const origin = launchBusyAccountOrigin();

  return origin === undefined ? busyAccountAnswer : busyAccountAt(origin);
}

/**
 * What this launch starts the host on: the device, or, where a flow names
 * the stubbed account service, the device with its sign-in sheet and every
 * service call answered by the stub (`standStubAuthServer`) and its socket
 * never reached.
 */
function launchOptions(): MobileHostStartOptions {
  const device = deviceSeams();

  const base = {
    errorReporting: crashReportsErrorReporting,
    fixture: launchFixtureProfile(),
    fixtureUpdateNeeded: launchUpdateNeeded(),
    fixtureMachineAsk: launchMachineAsk(),
    fixtureSetupOwed: launchSetupOwed(),
    fixtureInboxOff: launchInboxOff(),
    fixtureInboxFeed: launchInboxFeed(),
    fixtureDueReminder: launchDueReminder(),
    fixtureLandThreads: launchLandThreads(),
    fixtureLandManagerChat: launchLandManagerChat(),
    fixtureLongLists: launchLongLists(),
    fixtureLandRows: launchLandRows(),
    fixtureResetCredits: launchResetCredits(),
    fixtureDescriptionDiagram: launchDescriptionDiagram(),
    fixtureRefusesWrites: launchRefusesWrites(),
    fixtureMediaOrigin: launchMediaOrigin(),
    fixtureStreamTurn: launchStreamTurn(),
    appVersion: APP_VERSION,
    stateRoot: hostStateRoot(),
  };

  if (!launchStubsAuthServer()) return { ...base, device };
  standStubAuthServer(busyAccountStub());

  return {
    ...base,
    device: {
      ...device,
      authSession: stubAuthSession,
      openSocket: () => Effect.succeed({ unreachable: true }),
    },
  };
}

/** How long the task list's indexes wait for the JavaScript thread to stand idle, once they may be built, before they are built anyway. */
const INDEX_IDLE_TIMEOUT_MS = 2_000;

/**
 * Builds the task list's indexes once (`indexTaskList`), when the
 * JavaScript thread first stands idle after the account gate opened
 * (`LAUNCH_PHASE.GATE_OPEN`) and the list holds its tasks: after the
 * launch's own reads and draws, and before a task's page is opened, whose
 * windows read by them. Note that they wait for the list's rows, since
 * indexes standing over an empty list are updated row by row as its first
 * answer lands, which slowed that answer's draw by half again. Answers how
 * to stop waiting.
 */
function indexWhenListed(following: FollowedAppStateInto): () => void {
  const { tasks } = following.taskList;
  let idle: number | undefined;
  let stopHearing = (): void => {};

  const schedule = (): void => {
    if (idle !== undefined || launchPhaseMs(LAUNCH_PHASE.GATE_OPEN) === undefined) return;

    if (tasks.size === 0) return;
    stopHearing();
    idle = requestIdleCallback(following.indexTaskList, { timeout: INDEX_IDLE_TIMEOUT_MS });
  };

  const stopPhases = hearLaunchPhases(schedule);
  const rows = tasks.subscribeChanges(schedule, { includeInitialState: false });

  stopHearing = () => {
    stopPhases();
    rows.unsubscribe();
  };

  schedule();

  return () => {
    stopHearing();

    if (idle !== undefined) cancelIdleCallback(idle);
  };
}

/**
 * Starts the host once, follows its document into a Query client of the
 * app's own, and draws the screens once the first reading is in it: the
 * account as the Keychain holds it, read as soon as the composers have
 * started, while the account's concerns open beside the screens
 * (`compose-mobile.ts`), as a sign-in opens them, so the tabs draw what the
 * phone keeps as the app starts. The launch splash stands over the root
 * until the screens first drew (`splash.ts`), so the empty root drawn
 * before the first reading is never seen. A host that cannot stand, or whose
 * opening ends in a defect, is said on the console, reported to Sentry, and
 * shown in the screens' place with Try again, which starts it again, rather
 * than drawing an empty Inbox over nothing; a host that stands but refuses
 * its first read is said on the console too, and the screens draw over the
 * empty client, which the next delivery fills. Note that nothing of the
 * splash waits on the opening's end, which a step that never ends would
 * hold forever: the Inbox the launch landed on holds it for its first read,
 * a second at most (`splash.ts`). The host is drained as the tree unmounts,
 * which on a device is the app ending.
 */
export function HostProvider({ children }: { readonly children: ReactNode }) {
  useEffect(() => followQueryLifecycle(AppState, onNetworkChanged), []);
  const [standing, setStanding] = useState<Standing | undefined>(undefined);
  // Each press of Try again starts the host anew.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    let started: StandingMobileHost | undefined;
    let stopFollowing: (() => void) | undefined;
    setStanding(undefined);
    noteHostStarting();

    const failed = (said: string, cause: unknown) => {
      console.error(said, cause);
      reportHostFailure(cause);

      if (live) setStanding({ failed: true });
    };

    startMobileHost(launchOptions()).then(
      async (host) => {
        started = host;
        noteLaunchPhase(LAUNCH_PHASE.STARTED);

        // Note that a close, Try again's or the app's, ends the opening too, which says nothing, since nobody is left to tell.
        host.opened.catch((cause: unknown) => {
          if (live) failed("The account's concerns could not open.", cause);
        });

        const client = new QueryClient();
        const following = followAppStateInto(host.bridge, client);
        const stopIndexing = indexWhenListed(following);

        stopFollowing = () => {
          stopIndexing();
          following.stop();
        };

        try {
          await following.written;
        } catch (error) {
          console.error(
            "The host's document could not be read; the next delivery asks again.",
            error,
          );
        }

        if (live) {
          noteHostStood();
          setStanding((held) =>
            held !== undefined && "failed" in held
              ? held
              : {
                  client,
                  taskList: following.taskList,
                  acts: host.acts,
                  follow: host.follow,
                  count: host.bridge.recordSurfaceEvent,
                  inboxRows: host.inboxRows,
                  taskListRows: host.taskListRows,
                },
          );
        } else void host.close();
      },
      (cause: unknown) => failed("The app's host could not start.", cause),
    );

    return () => {
      live = false;
      stopFollowing?.();
      void started?.close();
    };
  }, [attempt]);
  // Note that the splash stands over the launch until the screens, or the failure in their place, first draw, so no blank screen shows while the host starts; a failure lets it go whatever the landing list waited on.
  useEffect(() => {
    if (standing === undefined) return undefined;

    if ("failed" in standing) releaseSplashForLanding();

    return releaseSplashAfterFrame();
  }, [standing]);

  if (standing === undefined) return null;

  if ("failed" in standing) {
    return <HostFailedScreen onRetry={() => setAttempt((count) => count + 1)} />;
  }

  return (
    <QueryClientProvider client={standing.client}>
      <HostActs.Provider value={standing.acts}>
        <HostFollows.Provider value={standing.follow}>
          <HostCounts.Provider value={standing.count}>
            <TaskListCollectionsContext.Provider value={standing.taskList}>
              <InboxRowsContext.Provider value={standing.inboxRows}>
                <TaskListRowsContext.Provider value={standing.taskListRows}>
                  {children}
                </TaskListRowsContext.Provider>
              </InboxRowsContext.Provider>
            </TaskListCollectionsContext.Provider>
          </HostCounts.Provider>
        </HostFollows.Provider>
      </HostActs.Provider>
    </QueryClientProvider>
  );
}
