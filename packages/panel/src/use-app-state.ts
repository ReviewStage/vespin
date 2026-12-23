import { TASKS_READ, type TasksView } from "@repo/features/tasks-view";
import type { AppStateSnapshot, TaskListDelivery } from "@repo/host/app-state";
import {
  type AppStateBeside,
  type AppStateBridgeReads,
  followAppStateOver,
  shareAppState,
} from "@repo/host/app-state-reads";
import {
  type TaskListAsks,
  type TaskListCollections,
  taskListFollowing,
} from "@repo/host/task-list-following";
import {
  type QueryClient,
  QueryObserver,
  queryOptions,
  useQueryClient,
} from "@tanstack/react-query";
import { Data, Effect, Predicate } from "effect";
import { useSyncExternalStore } from "react";
import { appBridge } from "./app-bridge.js";
import { QUERY_ROOT } from "./query-keys.js";
import { rendererPromise } from "./renderer-runtime.js";
import { onFixtureMoved } from "./tasks/fixture-moves.js";
import {
  handFixtureClient,
  loadedTasksFixture,
  loadTasksFixture,
} from "./tasks/tasks-fixture-loader.js";

export {
  memoizedSelect,
  type SignedInAccount,
  sameAccount,
  selectAccount,
  selectAdminAccess,
  selectAdminAccessPending,
  selectAppSettingsView,
  selectAudio,
  selectCapability,
  selectDeveloperMode,
  selectExperiment,
  selectInbox,
  selectInboxTasks,
  selectInboxWaiting,
  selectMachineCommandDevice,
  selectMachineCommands,
  selectManagerChat,
  selectManagerChatAsks,
  selectManagerChatThread,
  selectMirrors,
  selectNetwork,
  selectNotifications,
  selectPermissionCoach,
  selectPoolThread,
  selectPortForwarding,
  selectRefusedAgents,
  selectRepositoryList,
  selectRun,
  selectSessionReplay,
  selectSettingsHeld,
  selectSharesUsageData,
  selectShownInboxViews,
  selectSignedIn,
  selectStoredExperimentChoices,
  selectSyncApplied,
  selectTasks,
  selectVoiceCall,
  selectWorkspaceOrder,
  selectWorkspaces,
  supportAccessStanding,
} from "@repo/host/app-state-reads";

class AppStateUnread extends Data.TaggedError("AppStateUnread")<{
  readonly cause: unknown;
}> {}

function staged(state: AppStateSnapshot): Promise<AppStateSnapshot> {
  return Promise.all([loadTasksFixture(), import("./tasks/fixture-drafts.js")]).then(
    ([, { keepFixtureDrafts }]) => {
      const laid = loadedTasksFixture()?.fixtureAppState(state) ?? state;
      keepFixtureDrafts(laid);

      return laid;
    },
  );
}

const firstRead: Effect.Effect<AppStateSnapshot, AppStateUnread> = Effect.flatMap(
  Effect.tryPromise({
    try: () => appBridge().requestAppState(),
    catch: (cause) => new AppStateUnread({ cause }),
  }),
  ({ taskList: _lists, taskListMore: _more, taskListAnswered: _answered, ...read }) =>
    read.run.fixtureMode ? Effect.promise(() => staged(read)) : Effect.succeed(read),
);

export const appStateQuery = queryOptions({
  queryKey: [QUERY_ROOT.APP_STATE],
  queryFn: ({ client }) =>
    rendererPromise(firstRead).then((read) => {
      const held: AppStateSnapshot | undefined = client.getQueryData([QUERY_ROOT.APP_STATE]);

      return held !== undefined && held.version >= read.version ? held : read;
    }),
  staleTime: Infinity,
  structuralSharing: shareAppState,
  retry: false,
});

function heard(): AppStateBridgeReads | undefined {
  try {
    const bridge = appBridge();

    if (!Predicate.isFunction(bridge.onAppState)) return undefined;

    return {
      requestAppState: () => bridge.requestAppState(),
      onAppState: (listener) => bridge.onAppState(listener),
    };
  } catch {
    return undefined;
  }
}

type AppStatePatch = (state: AppStateSnapshot) => AppStateSnapshot;

interface DrawnAhead {
  handed: AppStateSnapshot | undefined;
  patches: readonly AppStatePatch[];
  written: AppStateSnapshot | undefined;
}

const drawnAhead = new WeakMap<QueryClient, DrawnAhead>();

function aheadOf(client: QueryClient): DrawnAhead {
  const held = drawnAhead.get(client);

  if (held !== undefined) return held;
  const made: DrawnAhead = { handed: undefined, patches: [], written: undefined };
  drawnAhead.set(client, made);

  return made;
}

function writeAppState(client: QueryClient, state: AppStateSnapshot): AppStateSnapshot | undefined {
  const stamped = client.getQueryState(appStateQuery.queryKey)?.dataUpdatedAt;

  return client.setQueryData(
    appStateQuery.queryKey,
    state,
    stamped === undefined ? undefined : { updatedAt: stamped },
  );
}

function writeHanded(client: QueryClient, state: AppStateSnapshot): void {
  const ahead = aheadOf(client);
  ahead.handed = state;
  ahead.written = writeAppState(
    client,
    ahead.patches.reduce((drawn, patch) => patch(drawn), state),
  );
}

export function drawAhead(
  client: QueryClient,
  patch: AppStatePatch,
  settled: Promise<unknown>,
): void {
  const ahead = aheadOf(client);
  ahead.patches = [...ahead.patches, patch];
  const now = appStateIn(client);

  if (now !== undefined) ahead.written = writeAppState(client, patch(now));

  const done = () => {
    ahead.patches = ahead.patches.filter((each) => each !== patch);

    if (ahead.handed !== undefined && appStateIn(client) === ahead.written) {
      writeHanded(client, ahead.handed);
    }
  };

  settled.then(done, done);
}

export interface AppStateFollowing {
  readonly written: Promise<void>;
  readonly taskList: TaskListCollections;
  readonly stop: () => void;
}

function afterPaint(then: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const frame = requestAnimationFrame(() => {
    timer = setTimeout(then, 0);
  });

  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}

function taskListAsks(): TaskListAsks {
  return {
    page: (ask) => appBridge().pageTaskList(ask),
    want: (ask, wanted) => appBridge().wantTaskListRows(ask, wanted),
    afterPaint,
  };
}

export function followAppState(client: QueryClient): AppStateFollowing {
  let following = true;
  let staging: Promise<void> | undefined;
  const taskList = taskListFollowing(taskListAsks());
  let fixtureRun: boolean | undefined;
  let rowsHeard: TaskListDelivery[] = [];

  const heardRun = (fixture: boolean): void => {
    fixtureRun = fixture;

    if (fixture) rowsHeard = [];
  };

  const takeRowsHeard = (): void => {
    const waiting = rowsHeard;
    rowsHeard = [];

    for (const delivery of waiting) taskList.deliver(delivery);
  };

  const shown = (state: AppStateSnapshot): void => {
    writeHanded(client, state);
    taskList.loaded(state.tasks.listStatus === TASKS_READ.READY);

    const staged = loadedTasksFixture()?.fixtureTasksView(state.run);

    if (staged !== undefined) taskList.write(state.version, staged);
  };

  const write = (state: AppStateSnapshot): Promise<void> | undefined => {
    if (fixtureRun === undefined) heardRun(state.run.fixtureMode);

    if (!state.run.fixtureMode && staging === undefined) {
      shown(state);
      takeRowsHeard();

      return undefined;
    }

    const next = (staging ?? Promise.resolve())
      .then(() => staged(state))
      .then(
        (stagedState) => {
          if (following) shown(stagedState);
        },
        (cause: unknown) => {
          console.error("A fixture run's document could not be staged.", cause);
          taskList.trouble(cause);
        },
      )
      .then(() => {
        if (staging === next) staging = undefined;
      });

    staging = next;

    return next;
  };

  const takeBack = handFixtureClient(client);
  const hearing = heard();

  const beside: AppStateBeside = {
    heard: ({ taskList: rows }) => {
      if (rows === undefined) return;

      if (fixtureRun === undefined) rowsHeard.push(rows);
      else if (!fixtureRun) taskList.deliver(rows);
    },
    read: (read, lists, pages) => {
      if (fixtureRun === undefined) heardRun(read.run.fixtureMode);

      if (!fixtureRun) taskList.write(read.version, lists, pages);
    },
  };

  const followed =
    hearing === undefined
      ? undefined
      : followAppStateOver(
          hearing,
          write,
          (message, cause) => {
            console.error(message, cause);
          },
          beside,
        );

  const stopMoves = onFixtureMoved(() => {
    const held = followed?.held();

    if (held !== undefined) write(held);
  });

  const stopHolding = new QueryObserver(client, {
    ...appStateQuery,
    enabled: followed === undefined,
  }).subscribe(() => undefined);

  return {
    written: followed?.written ?? Promise.resolve(),
    taskList: taskList.collections,
    stop: () => {
      following = false;
      followed?.stop();
      stopMoves();
      stopHolding();
      takeBack();
      taskList.stop();
    },
  };
}

export const selectListedTasks = (state: AppStateSnapshot): TasksView =>
  loadedTasksFixture()?.fixtureTasksView(state.run) ?? state.tasks;

export const selectUpdateNeeded = (state: AppStateSnapshot): true | undefined =>
  state.network.updateNeeded;

export const selectSupportAccessInputs = (
  state: AppStateSnapshot,
): Pick<AppStateSnapshot, "access" | "account"> => ({
  access: state.access,
  account: state.account,
});

export const selectFixtureMode = (state: AppStateSnapshot): boolean =>
  state.run.fixtureMode === true;

export const selectFixtureStaged = (state: AppStateSnapshot): boolean =>
  loadedTasksFixture()?.fixtureTasksView(state.run) !== undefined;

export const AGENTS_LISTED = {
  CARRIED: "carried",
  FAILED: "failed",
  READING: "reading",
} as const;

export type AgentsListed = (typeof AGENTS_LISTED)[keyof typeof AGENTS_LISTED];

export const selectAgentsListed = (state: AppStateSnapshot): AgentsListed => {
  const listed = selectListedTasks(state);

  if (listed.listed === true) return AGENTS_LISTED.CARRIED;

  return listed.listStatus === TASKS_READ.FAILED ? AGENTS_LISTED.FAILED : AGENTS_LISTED.READING;
};

export const selectWorkspacesFailed = (state: AppStateSnapshot): boolean =>
  selectListedTasks(state).workspacesStatus === TASKS_READ.FAILED;

export function appStateIn(client: QueryClient): AppStateSnapshot | undefined {
  return client.getQueryData(appStateQuery.queryKey);
}

interface SharedSlice<Slice> {
  readonly now: () => Slice | undefined;
  readonly subscribe: (heard: () => void) => () => void;
}

interface SliceRead<Slice> {
  readonly state: AppStateSnapshot | undefined;
  readonly slice: Slice | undefined;
}

interface DocumentHearing {
  readonly heard: Set<(state: AppStateSnapshot | undefined) => void>;
  stop: (() => void) | undefined;
}

const documentHearings = new WeakMap<QueryClient, DocumentHearing>();

const sharedSlices = new WeakMap<QueryClient, WeakMap<object, SharedSlice<unknown>>>();

function isAppStateQuery(queryKey: readonly unknown[]): boolean {
  return queryKey.length === 1 && queryKey[0] === QUERY_ROOT.APP_STATE;
}

export function onDocumentWritten(
  client: QueryClient,
  heard: (state: AppStateSnapshot | undefined) => void,
): () => void {
  const hearing = documentHearings.get(client) ?? { heard: new Set(), stop: undefined };
  documentHearings.set(client, hearing);
  hearing.heard.add(heard);

  hearing.stop ??= client.getQueryCache().subscribe((event) => {
    if (!isAppStateQuery(event.query.queryKey)) return;

    if (event.type !== "updated" && event.type !== "removed") return;
    // SAFETY: the document's query holds the document.
    const held = event.query.state.data as AppStateSnapshot | undefined;
    const state = event.type === "removed" ? undefined : held;

    for (const each of [...hearing.heard]) each(state);
  });

  return () => {
    hearing.heard.delete(heard);

    if (hearing.heard.size > 0) return;
    hearing.stop?.();
    hearing.stop = undefined;
  };
}

function sharedSlice<Slice>(
  client: QueryClient,
  select: (state: AppStateSnapshot) => Slice,
): SharedSlice<Slice> {
  const byClient = sharedSlices.get(client) ?? new WeakMap<object, SharedSlice<unknown>>();
  sharedSlices.set(client, byClient);
  const held = byClient.get(select);

  if (held !== undefined) {
    // SAFETY: a slice is kept under the select that cuts it, so the one found under `select` is a `Slice`'s.
    return held as SharedSlice<Slice>;
  }

  let read: SliceRead<Slice> = { state: undefined, slice: undefined };

  const sliced = (state: AppStateSnapshot | undefined): Slice | undefined => {
    if (state !== read.state) {
      read = {
        state,
        slice: state === undefined ? undefined : shareAppState(read.slice, select(state)),
      };
    }

    return read.slice;
  };

  const now = () => sliced(appStateIn(client));
  const readers = new Set<() => void>();
  let told = now();
  let stop: (() => void) | undefined;

  const heard = (state: AppStateSnapshot | undefined) => {
    const slice = sliced(state);

    if (slice === told) return;
    told = slice;

    for (const reader of readers) reader();
  };

  const made: SharedSlice<Slice> = {
    now,
    subscribe: (reader) => {
      if (readers.size === 0) {
        told = now();
        stop = onDocumentWritten(client, heard);
      }

      readers.add(reader);

      return () => {
        readers.delete(reader);

        if (readers.size > 0) return;
        stop?.();
        stop = undefined;
        read = { state: undefined, slice: undefined };
        told = undefined;
      };
    },
  };

  byClient.set(select, made);

  return made;
}

export function useAppStateSlice<Slice>(
  select: (state: AppStateSnapshot) => Slice,
): Slice | undefined {
  const slice = sharedSlice(useQueryClient(), select);

  return useSyncExternalStore(slice.subscribe, slice.now, slice.now);
}
