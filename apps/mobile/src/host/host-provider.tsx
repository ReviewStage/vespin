import type { RecordSurfaceEvent } from "@repo/features/analytics";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { ActPortClient } from "@repo/host/contract";
import type { InboxRowsSource } from "@repo/host/inbox-rows";
import type { KeptNowRead } from "@repo/host/kept-now";
import { type ReadWindow, readWindow } from "@repo/host/read-window";
import { indexWhenSettled, type TaskListCollections } from "@repo/host/task-list-following";
import {
  listenToGroups,
  listenToRow,
  type RowGroupOf,
  rowKeysInGroup,
} from "@repo/host/task-list-row-readers";
import type { Collection } from "@tanstack/react-db";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Effect } from "effect";
import Constants from "expo-constants";
import { useNavigation } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import {
  createContext,
  type ReactNode,
  startTransition,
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
import { releaseSplashAfterFrame } from "../splash.js";
import { onAppActiveChanged } from "./app-active.js";
import { deviceSeams, hostStateRoot, onNetworkChanged } from "./device-seams.js";
import { failedHostStart } from "./host-start-failure.js";
import { InboxRowsContext } from "./inbox-rows-context.js";
import { KeptNowContext } from "./kept-now-context.js";
import {
  launchBusyAccount,
  launchBusyAccountOrigin,
  launchFixtureProfile,
  launchFixtureScenario,
  launchStubsAuthServer,
} from "./launch-arguments.js";
import {
  type HostFollow,
  type MobileHostStartOptions,
  type StandingMobileHost,
  startMobileHost,
} from "./mobile-runtime.js";
import { appQueryClient, followQueryLifecycle } from "./query-lifecycle.js";
import { type StubAnswer, standStubAuthServer, stubAuthSession } from "./stub-auth-server.js";
import { appState, type FollowedAppStateInto, followAppStateInto } from "./use-app-state.js";
import { warmIntl } from "./warm-intl.js";

const UNVERSIONED = "0.0.0";

export const APP_VERSION = Constants.expoConfig?.version ?? UNVERSIONED;

export type HostCount = RecordSurfaceEvent;

type Standing =
  | {
      readonly client: QueryClient;
      readonly taskList: TaskListCollections;
      readonly acts: ActPortClient;
      readonly follow: HostFollow;
      readonly count: HostCount;
      readonly inboxRows: InboxRowsSource;
      readonly keptNow: KeptNowRead;
      readonly begin: () => void;
    }
  | { readonly failed: true };

const HostActs = createContext<ActPortClient | undefined>(undefined);

const HostFollows = createContext<HostFollow | undefined>(undefined);

const HostCounts = createContext<HostCount | undefined>(undefined);

const TaskListCollectionsContext = createContext<TaskListCollections | undefined>(undefined);

export function useHostActs(): ActPortClient {
  const acts = useContext(HostActs);

  if (acts === undefined) throw new Error("A screen acted outside the host's provider.");

  return acts;
}

export function useHostFollow(): HostFollow {
  const follow = useContext(HostFollows);

  if (follow === undefined) throw new Error("A screen followed outside the host's provider.");

  return follow;
}

export function useHostCount(): HostCount {
  const count = useContext(HostCounts);

  if (count === undefined) throw new Error("A screen counted outside the host's provider.");

  return count;
}

export function useTaskListCollections(): TaskListCollections {
  const collections = useContext(TaskListCollectionsContext);

  if (collections === undefined) {
    throw new Error("A screen read the task list outside the host's provider.");
  }

  return collections;
}

const NO_ROWS: readonly never[] = [];

const LISTEN_TO_NOTHING = (): (() => void) => () => {};

interface GroupsHeld<Row> {
  readonly ready: boolean;
  readonly failed: boolean;
  readonly members: readonly Row[];
  readonly read: ReadWindow<Row>;
}

function sameRows<Row>(one: readonly Row[], other: readonly Row[]): boolean {
  return one.length === other.length && one.every((row, at) => row === other[at]);
}

function useSameKeys(keys: readonly string[]): readonly string[] {
  const [held, hold] = useState(keys);
  const same = sameRows(held, keys);

  if (!same) hold(keys);

  return same ? held : keys;
}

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

export function useTaskListRowsOf<Row extends object>(
  collection: Collection<Row, string>,
  asked: readonly string[],
): readonly Row[] {
  const keys = useSameKeys(asked);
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

export function useTaskListGroupsRead<Row extends object>(
  collection: Collection<Row, string>,
  groupOf: RowGroupOf<Row>,
  asked: readonly string[],
  order: (one: Row, other: Row) => number,
): ReadWindow<Row> {
  const groups = useSameKeys(asked);
  const held = useRef<GroupsHeld<Row> | undefined>(undefined);

  const read = useCallback((): ReadWindow<Row> => {
    const ready = collection.isReady();
    const failed = collection.status === "error" || collection.status === "crashed";

    const members = !ready
      ? NO_ROWS
      : groups.flatMap((group) =>
          [...rowKeysInGroup(collection, groupOf, group)].flatMap((key) => {
            const row = collection.get(key);

            return row === undefined ? [] : [row];
          }),
        );

    const last = held.current;

    if (
      last !== undefined &&
      last.ready === ready &&
      last.failed === failed &&
      sameRows(last.members, members)
    )
      return last.read;

    const rows = members.toSorted(order);
    const next = readWindow({ enabled: true, ready, failed, rows }, undefined);
    held.current = { ready, failed, members, read: next };

    return next;
  }, [collection, groupOf, groups, order]);

  const subscribe = useCallback(
    (heard: () => void) => {
      const hear = (): void => {
        const was = held.current?.read;

        if (read() !== was) heard();
      };

      const stopGroups = listenToGroups(collection, groupOf, (touched) => {
        if (groups.some((group) => touched.has(group))) hear();
      });

      const stopStatus = collection.on("status:change", hear);

      return () => {
        stopGroups();
        stopStatus();
      };
    },
    [collection, groupOf, groups, read],
  );

  return useSyncExternalStore(subscribe, read);
}

const LAUNCH_SETTLED_IDLE_MS = 2000;

function launchDrawn(): boolean {
  return (
    launchPhaseMs(LAUNCH_PHASE.INBOX) !== undefined &&
    launchPhaseMs(LAUNCH_PHASE.GATE_OPEN) !== undefined
  );
}

const LAUNCH_SETTLED = { settled: false, waiting: false, hearers: new Set<() => void>() };

function settleWhenDrawn(): void {
  if (LAUNCH_SETTLED.settled || LAUNCH_SETTLED.waiting || !launchDrawn()) return;
  LAUNCH_SETTLED.waiting = true;

  requestIdleCallback(
    () => {
      LAUNCH_SETTLED.settled = true;

      for (const heard of LAUNCH_SETTLED.hearers) heard();
      warmIntl();
    },
    { timeout: LAUNCH_SETTLED_IDLE_MS },
  );
}

function hearLaunchSettled(heard: () => void): () => void {
  LAUNCH_SETTLED.hearers.add(heard);
  const stopPhases = hearLaunchPhases(settleWhenDrawn);
  settleWhenDrawn();

  return () => {
    LAUNCH_SETTLED.hearers.delete(heard);
    stopPhases();
  };
}

export function useLaunchSettled(): boolean {
  return useSyncExternalStore(hearLaunchSettled, () => LAUNCH_SETTLED.settled);
}

export function useWholeListRead(): boolean {
  const navigation = useNavigation();
  const [begun, begin] = useState(() => navigation.isFocused() || LAUNCH_SETTLED.settled);
  const settled = useDeferredValue(useLaunchSettled());

  useFocusEffect(
    useCallback(() => {
      startTransition(() => begin(true));
    }, []),
  );

  useEffect(() => {
    if (settled) begin(true);
  }, [settled]);

  return begun || settled;
}

async function busyAccountStub(): Promise<StubAnswer | undefined> {
  if (!launchBusyAccount()) return undefined;
  const { busyAccountAnswer, busyAccountAt } = await import("../dev/busy-account-server.js");
  const origin = launchBusyAccountOrigin();

  return origin === undefined ? busyAccountAnswer : busyAccountAt(origin);
}

async function launchOptions(): Promise<MobileHostStartOptions> {
  const device = deviceSeams();

  const base = {
    errorReporting: crashReportsErrorReporting,
    fixture: launchFixtureProfile(),
    fixtureScenario: launchFixtureScenario(),
    appVersion: APP_VERSION,
    stateRoot: hostStateRoot(),
  };

  if (!launchStubsAuthServer()) return { ...base, device };
  standStubAuthServer(await busyAccountStub());

  return {
    ...base,
    device: {
      ...device,
      authSession: stubAuthSession,
      openSocket: () => Effect.succeed({ unreachable: true }),
    },
  };
}

async function startHost(): Promise<StandingMobileHost> {
  return startMobileHost(await launchOptions());
}

const INDEX_IDLE_TIMEOUT_MS = 2_000;

function taskListAnswered(): boolean {
  const tasks = appState.now()?.tasks;

  return tasks?.listAnswered === true || tasks?.listStatus === TASKS_READ.FAILED;
}

function indexWhenAnswered(following: FollowedAppStateInto): () => void {
  const { tasks, agents } = following.taskList;

  return indexWhenSettled(following.indexTaskList, {
    answered: taskListAnswered,
    hearAnswer: appState.hear,
    hearMoves: (heard) => {
      const taskMoves = tasks.subscribeChanges(heard, { includeInitialState: false });
      const agentMoves = agents.subscribeChanges(heard, { includeInitialState: false });

      return () => {
        taskMoves.unsubscribe();
        agentMoves.unsubscribe();
      };
    },
    after: (ms, then) => {
      const timer = setTimeout(then, ms);

      return () => clearTimeout(timer);
    },
    whenIdle: (then) => {
      const idle = requestIdleCallback(then, { timeout: INDEX_IDLE_TIMEOUT_MS });

      return () => cancelIdleCallback(idle);
    },
  });
}

export function HostProvider({ children }: { readonly children: ReactNode }) {
  useEffect(() => followQueryLifecycle(onAppActiveChanged, onNetworkChanged), []);
  const [standing, setStanding] = useState<Standing | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    let started: StandingMobileHost | undefined;
    let stopFollowing: (() => void) | undefined;
    let stopWaiting: (() => void) | undefined;
    setStanding(undefined);
    noteHostStarting();

    const failed = (said: string, cause: unknown) => {
      console.error(said, cause);
      stopWaiting?.();
      stopWaiting = failedHostStart({
        front: AppState.currentState !== "background",
        onAppActiveChanged,
        shown: () => {
          reportHostFailure(cause);

          if (live) setStanding({ failed: true });
        },
        retried: () => {
          if (live) setAttempt((count) => count + 1);
        },
      });
    };

    startHost().then(
      async (host) => {
        if (!live) {
          void host.close();

          return;
        }

        started = host;
        noteLaunchPhase(LAUNCH_PHASE.STARTED);

        host.opened.catch((cause: unknown) => {
          if (live) failed("The account's concerns could not open.", cause);
        });

        const client = appQueryClient();
        const following = followAppStateInto(host.bridge, client);
        const stopIndexing = indexWhenAnswered(following);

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
                  count: host.count,
                  inboxRows: host.inboxRows,
                  keptNow: host.keptNow,
                  begin: host.begin,
                },
          );
        } else void host.close();
      },
      (cause: unknown) => failed("The app's host could not start.", cause),
    );

    return () => {
      live = false;
      stopWaiting?.();
      stopFollowing?.();
      void started?.close();
    };
  }, [attempt]);
  useEffect(() => {
    if (standing === undefined) return undefined;

    if (!("failed" in standing)) standing.begin();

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
                <KeptNowContext.Provider value={standing.keptNow}>
                  {children}
                </KeptNowContext.Provider>
              </InboxRowsContext.Provider>
            </TaskListCollectionsContext.Provider>
          </HostCounts.Provider>
        </HostFollows.Provider>
      </HostActs.Provider>
    </QueryClientProvider>
  );
}
