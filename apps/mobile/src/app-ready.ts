import {
  PRODUCT_BUILD_LAUNCH,
  PRODUCT_FIRST_ROWS,
  PRODUCT_LANDING,
  PRODUCT_READ_STATE,
  PRODUCT_READY_AFTER,
  PRODUCT_SURFACE_EVENT,
  type ProductBuildLaunch,
  type ProductFirstRows,
  type ProductLanding,
  type ProductLaunchSeconds,
  type ProductReadState,
  type ProductReadyAfter,
  productLaunchSeconds,
  productLoadCount,
  productOpenMilliseconds,
  productSessionCountBucket,
  productThreadCount,
} from "@repo/features/analytics";
import { LIVE_READ } from "@repo/features/live-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { atForeground } from "@repo/runtime/effect";
import { useQueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Settings } from "react-native";
import { finishLaunchTrace } from "./crash-reports.js";
import { crashReportsModule } from "./crash-reports-module.js";
import { FIRST_FRAME_WAIT_MS } from "./first-frame.js";
import { type HostCount, useHostCount } from "./host/host-provider.js";
import { launchBusyAccount } from "./host/launch-arguments.js";
import { appState, useAppState } from "./host/use-app-state.js";
import { forgetInboxKept, inboxKeptStore, inboxThreadsKept } from "./inbox/inbox-threads-kept.js";
import { APP_BUILD, INSTALLED_BUILD_NUMBER } from "./installed-build.js";
import { type LaunchLongTask, launchLongTasksWithin } from "./launch-load.js";
import {
  hearLaunchPhases,
  LAUNCH_PHASE,
  type LaunchPhase,
  launchDelivered,
  launchPhaseMs,
  launchPhaseNoted,
  launchPhasesReached,
  launchStood,
  nativeLaunchMs,
  noteLaunchPhase,
  sinceLaunch,
} from "./launch-phases.js";
import {
  foregroundClock,
  launchActiveAt,
  launchForegroundAfter,
  launchFrontAt,
  launchLeftFront,
} from "./launch-state.js";
import { LAUNCH_TRACE_END } from "./launch-trace.js";
import { RIG_FILE, writeRigFile } from "./rig-files.js";

const NOT_READY_MS = 10_000;

interface ReadyRun {
  counted: boolean;
  readonly signedInAt: number | undefined;
  leftSinceSignIn: boolean;
  firstShownKept: boolean | undefined;
  landedOn: ProductLanding | undefined;
}

function readyRun(signedInAt?: number): ReadyRun {
  return {
    counted: false,
    signedInAt,
    leftSinceSignIn: false,
    firstShownKept: undefined,
    landedOn: undefined,
  };
}

let run: ReadyRun = readyRun();

let notReadyCounted = false;

let stopWatching: () => void = () => undefined;

let readyClaims = 0;

const claimListeners = new Set<() => void>();

if (launchBusyAccount()) {
  hearLaunchPhases(() => {
    writeRigFile(RIG_FILE.LAUNCH_STAGES, JSON.stringify(launchPhasesReached()));
  });
}

const LAUNCH_STARTED_AT = (() => {
  const since = sinceLaunch();

  return since === undefined ? undefined : Date.now() - since;
})();

const BUILD_NUMBER = INSTALLED_BUILD_NUMBER;

const LAUNCHED_BUILD_KEY = "launchedBuild";

const BUILD_LAUNCH: ProductBuildLaunch | undefined =
  BUILD_NUMBER === undefined
    ? undefined
    : Settings.get(LAUNCHED_BUILD_KEY) === BUILD_NUMBER
      ? PRODUCT_BUILD_LAUNCH.LATER
      : PRODUCT_BUILD_LAUNCH.FIRST;

function noteLanding(landing: ProductLanding): void {
  run.landedOn ??= landing;
}

function rememberLaunchedBuild(): void {
  if (BUILD_NUMBER !== undefined) Settings.set({ [LAUNCHED_BUILD_KEY]: BUILD_NUMBER });
}

function launchMarks(landing: ProductLanding | undefined) {
  return {
    landing: landing ?? run.landedOn ?? PRODUCT_LANDING.OTHER,
    ...(BUILD_LAUNCH === undefined ? undefined : { build_launch: BUILD_LAUNCH }),
  };
}

function stageRungs(rung: (ms: number | undefined) => ProductLaunchSeconds | undefined) {
  const kept = rung(launchPhaseMs(LAUNCH_PHASE.KEPT));
  const keptTold = rung(launchPhaseMs(LAUNCH_PHASE.KEPT_TOLD));
  const keptRows = rung(launchPhaseMs(LAUNCH_PHASE.KEPT_ROWS));
  const inboxSent = rung(launchPhaseMs(LAUNCH_PHASE.INBOX_SENT));
  const inboxAnswered = rung(launchPhaseMs(LAUNCH_PHASE.INBOX_ANSWERED));
  const gateAccess = rung(launchPhaseMs(LAUNCH_PHASE.GATE_ACCESS));
  const gateTasks = rung(launchPhaseMs(LAUNCH_PHASE.GATE_TASKS));
  const gateWorkspaces = rung(launchPhaseMs(LAUNCH_PHASE.GATE_WORKSPACES));
  const gateAgents = rung(launchPhaseMs(LAUNCH_PHASE.GATE_AGENTS));
  const gateOpen = rung(launchPhaseMs(LAUNCH_PHASE.GATE_OPEN));

  return {
    ...(kept === undefined ? undefined : { kept_seconds: kept }),
    ...(keptTold === undefined ? undefined : { kept_told_seconds: keptTold }),
    ...(keptRows === undefined ? undefined : { kept_rows_seconds: keptRows }),
    ...(inboxSent === undefined ? undefined : { inbox_sent_seconds: inboxSent }),
    ...(inboxAnswered === undefined ? undefined : { inbox_answered_seconds: inboxAnswered }),
    ...(gateAccess === undefined ? undefined : { gate_access_seconds: gateAccess }),
    ...(gateTasks === undefined ? undefined : { gate_tasks_seconds: gateTasks }),
    ...(gateWorkspaces === undefined ? undefined : { gate_workspaces_seconds: gateWorkspaces }),
    ...(gateAgents === undefined ? undefined : { gate_agents_seconds: gateAgents }),
    ...(gateOpen === undefined ? undefined : { gate_open_seconds: gateOpen }),
  };
}

function heldOnTheWayToScreens(): readonly LaunchLongTask[] | undefined {
  const started = launchPhaseMs(LAUNCH_PHASE.STARTED);
  const screens = launchPhaseMs(LAUNCH_PHASE.SCREENS);

  return started === undefined || screens === undefined
    ? undefined
    : launchLongTasksWithin(started, screens);
}

function heldMs(tasks: readonly LaunchLongTask[]): number {
  return tasks.reduce((sum, task) => sum + task.to - task.from, 0);
}

function inboxReadOf(state: AppStateSnapshot): ProductReadState {
  const read = state[LIVE_READ.INBOX_ITEMS];

  if (read.failed === true) return PRODUCT_READ_STATE.FAILED;

  if (read.rows === undefined) return PRODUCT_READ_STATE.OUT;

  return read.kept === true ? PRODUCT_READ_STATE.KEPT : PRODUCT_READ_STATE.ANSWERED;
}

function tasksReadOf(state: AppStateSnapshot): ProductReadState {
  const { listStatus, listed } = state.tasks;

  if (listStatus === TASKS_READ.FAILED) return PRODUCT_READ_STATE.FAILED;

  if (listStatus === TASKS_READ.READY) return PRODUCT_READ_STATE.ANSWERED;

  return listed === true ? PRODUCT_READ_STATE.KEPT : PRODUCT_READ_STATE.OUT;
}

function workspacesReadOf(state: AppStateSnapshot): ProductReadState {
  const { workspacesStatus, workspaces } = state.tasks;

  if (workspacesStatus === TASKS_READ.FAILED) return PRODUCT_READ_STATE.FAILED;

  if (workspacesStatus === TASKS_READ.READY) return PRODUCT_READ_STATE.ANSWERED;

  return workspaces.length > 0 ? PRODUCT_READ_STATE.KEPT : PRODUCT_READ_STATE.OUT;
}

function sinceProcessStart(ms: number): number | undefined {
  const startedAt = LAUNCH_STARTED_AT;

  try {
    const processAt = crashReportsModule.processStartedAt();

    if (startedAt === undefined || processAt === null) return undefined;
    const native = nativeLaunchMs(processAt, startedAt);

    return native === undefined ? undefined : ms + native;
  } catch {
    return undefined;
  }
}

function hearClaims(listener: () => void): () => void {
  claimListeners.add(listener);

  return () => {
    claimListeners.delete(listener);
  };
}

function shiftClaims(by: number): void {
  readyClaims += by;

  for (const listener of claimListeners) listener();
}

function unclaimed(): boolean {
  return readyClaims === 0;
}

interface ReadyAt {
  readonly after: ProductReadyAfter;
  readonly from: number;
  readonly elapsed: number;
  readonly firstRows: ProductFirstRows;
  readonly landing: ProductLanding | undefined;
}

function countReady(count: HostCount, ready: ReadyAt): void {
  const { after, from, elapsed, firstRows, landing } = ready;

  const sinceFront = (ms: number | undefined) =>
    after === PRODUCT_READY_AFTER.SIGN_IN || ms === undefined ? undefined : Math.max(0, ms - from);

  const stood = sinceFront(launchStood()?.ms);
  const phase = (reachedPhase: LaunchPhase) => sinceFront(launchPhaseMs(reachedPhase));

  const evaluated = phase(LAUNCH_PHASE.EVALUATED);
  const account = phase(LAUNCH_PHASE.ACCOUNT);
  const local = phase(LAUNCH_PHASE.LOCAL);
  const started = phase(LAUNCH_PHASE.STARTED);
  const screens = phase(LAUNCH_PHASE.SCREENS);
  const committed = phase(LAUNCH_PHASE.COMMITTED);
  const firstFrame = phase(LAUNCH_PHASE.FIRST_FRAME);
  const drawn = phase(LAUNCH_PHASE.ROWS_DRAWN);
  const inbox = phase(LAUNCH_PHASE.INBOX);
  const held = after === PRODUCT_READY_AFTER.SIGN_IN ? undefined : heldOnTheWayToScreens();

  const stages = stageRungs((ms) => {
    const since = sinceFront(ms);

    return since === undefined ? undefined : productLaunchSeconds(since);
  });

  const activeAt = after === PRODUCT_READY_AFTER.LAUNCH ? launchActiveAt() : undefined;

  const fromProcess = after === PRODUCT_READY_AFTER.LAUNCH ? sinceProcessStart(elapsed) : undefined;

  const native = after === PRODUCT_READY_AFTER.LAUNCH ? sinceProcessStart(0) : undefined;

  if (after === PRODUCT_READY_AFTER.LAUNCH) {
    finishLaunchTrace(after, { endMs: elapsed, activeMs: activeAt }, held);
  } else finishLaunchTrace(after);

  rememberLaunchedBuild();
  const marks = launchMarks(landing);

  if (launchBusyAccount()) {
    writeRigFile(
      RIG_FILE.APP_READY,
      JSON.stringify({
        launch_ms: elapsed,
        process_ms: fromProcess,
        local_ms: local,
        started_ms: started,
        screens_ms: screens,
        committed_ms: committed,
        first_frame_ms: firstFrame,
        screens_long_tasks: held?.length,
        screens_long_task_ms: held === undefined ? undefined : heldMs(held),
        inbox_ms: inbox,
        kept_rows_ms: phase(LAUNCH_PHASE.KEPT_ROWS),
        active_ms: activeAt,
        first_rows: firstRows,
        landing: marks.landing,
      }),
    );
  }

  const threads = inboxThreadsKept();
  const keptStore = inboxKeptStore();

  count(PRODUCT_SURFACE_EVENT.APP_READY, {
    launch_seconds: productLaunchSeconds(elapsed),
    ...(fromProcess === undefined
      ? undefined
      : { process_seconds: productLaunchSeconds(fromProcess) }),
    ...(native === undefined ? undefined : { native_seconds: productLaunchSeconds(native) }),
    ...(evaluated === undefined
      ? undefined
      : { evaluated_seconds: productLaunchSeconds(evaluated) }),
    ...(committed === undefined
      ? undefined
      : { committed_seconds: productLaunchSeconds(committed) }),
    ...(firstFrame === undefined
      ? undefined
      : { first_frame_seconds: productLaunchSeconds(firstFrame) }),
    ...(held === undefined
      ? undefined
      : {
          screens_long_tasks: productLoadCount(held.length),
          screens_long_task_ms: productOpenMilliseconds(heldMs(held)),
        }),
    ...(drawn === undefined ? undefined : { rows_drawn_seconds: productLaunchSeconds(drawn) }),
    ...(account === undefined ? undefined : { account_seconds: productLaunchSeconds(account) }),
    ...(local === undefined ? undefined : { local_seconds: productLaunchSeconds(local) }),
    ...(started === undefined ? undefined : { started_seconds: productLaunchSeconds(started) }),
    ...(screens === undefined ? undefined : { screens_seconds: productLaunchSeconds(screens) }),
    ...(inbox === undefined ? undefined : { inbox_seconds: productLaunchSeconds(inbox) }),
    ...stages,
    ...(activeAt === undefined ? undefined : { active_seconds: productLaunchSeconds(activeAt) }),
    ...(after === PRODUCT_READY_AFTER.SIGN_IN
      ? undefined
      : { deliveries: productSessionCountBucket(launchDelivered()) }),
    ...(threads === undefined ? undefined : { inbox_threads: productThreadCount(threads) }),
    ...(keptStore === undefined ? undefined : { kept_store: keptStore }),
    ...(stood === undefined ? undefined : { standing_seconds: productLaunchSeconds(stood) }),
    ...APP_BUILD,
    first_rows: firstRows,
    ready_after: after,
    ...marks,
  });
}

function afterFrameSettled(then: () => void): void {
  if (launchPhaseNoted(LAUNCH_PHASE.FIRST_FRAME)) {
    then();

    return;
  }

  let settled = false;

  const settle = () => {
    if (settled) return;
    settled = true;
    clearTimeout(given);
    stopPhases();
    away.remove();
    then();
  };

  const given = setTimeout(settle, FIRST_FRAME_WAIT_MS);

  const stopPhases = hearLaunchPhases(() => {
    if (launchPhaseNoted(LAUNCH_PHASE.FIRST_FRAME)) settle();
  });

  const away = AppState.addEventListener("change", (next) => {
    if (next !== "active") settle();
  });
}

export function noteSignedIn(): void {
  stopWatching();
  const next = readyRun(performance.now());
  run = next;
  forgetInboxKept();

  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "background") next.leftSinceSignIn = true;
  });

  stopWatching = () => {
    subscription.remove();
    stopWatching = () => undefined;
  };
}

const selectInboxKept = (state: AppStateSnapshot) => state[LIVE_READ.INBOX_ITEMS].kept === true;

function useReadyCount(
  shown: boolean,
  landing: ProductLanding | undefined,
  rowsKept: boolean | undefined,
  failed: boolean,
): void {
  const count = useHostCount();

  useEffect(() => {
    if (landing !== undefined) noteLanding(landing);
  }, [landing]);

  const splashGone = useSyncExternalStore(
    hearLaunchPhases,
    () => launchPhaseMs(LAUNCH_PHASE.SCREENS) !== undefined,
  );

  const rowsDrawn = useSyncExternalStore(
    hearLaunchPhases,
    () => launchPhaseMs(LAUNCH_PHASE.ROWS_DRAWN) !== undefined,
  );

  useEffect(() => {
    if (!failed) return undefined;
    const frame = requestAnimationFrame(() => noteLaunchPhase(LAUNCH_PHASE.FRONT_FAILED));

    return () => cancelAnimationFrame(frame);
  }, [failed]);

  const inboxKept = useAppState(selectInboxKept) ?? false;

  const keptRows = rowsKept ?? inboxKept;

  const drawnKept = useRef(false);

  useLayoutEffect(() => {
    drawnKept.current = rowsKept === true;
  });

  useEffect(() => {
    if (!shown) return undefined;
    const kept = drawnKept.current;

    const frame = requestAnimationFrame(() => {
      if (kept && !launchPhaseNoted(LAUNCH_PHASE.ROWS_DRAWN)) {
        noteLaunchPhase(LAUNCH_PHASE.KEPT_ROWS);
      }

      noteLaunchPhase(LAUNCH_PHASE.ROWS_DRAWN);
    });

    return () => cancelAnimationFrame(frame);
  }, [shown]);

  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setActive(state === "active"),
    );

    setActive(AppState.currentState === "active");

    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (run.counted || !shown) return;
    run.firstShownKept ??= keptRows;

    const after =
      run.signedInAt !== undefined
        ? PRODUCT_READY_AFTER.SIGN_IN
        : launchLeftFront()
          ? PRODUCT_READY_AFTER.FRONT
          : PRODUCT_READY_AFTER.LAUNCH;

    if (after === PRODUCT_READY_AFTER.SIGN_IN && run.leftSinceSignIn) {
      run.counted = true;
      stopWatching();
      finishLaunchTrace(after);

      return;
    }

    if (!active || AppState.currentState !== "active") return;

    if (after === PRODUCT_READY_AFTER.LAUNCH && (!splashGone || !rowsDrawn)) return;
    const from = after === PRODUCT_READY_AFTER.FRONT ? launchFrontAt() : 0;

    if (from === undefined) return;
    run.counted = true;
    stopWatching();
    const sinceStart = sinceLaunch();

    const elapsed =
      run.signedInAt !== undefined
        ? performance.now() - run.signedInAt
        : after === PRODUCT_READY_AFTER.LAUNCH
          ? launchPhaseMs(LAUNCH_PHASE.ROWS_DRAWN)
          : sinceStart === undefined
            ? undefined
            : sinceStart - from;

    if (elapsed === undefined) return;

    const firstRows = run.firstShownKept ? PRODUCT_FIRST_ROWS.KEPT : PRODUCT_FIRST_ROWS.FEED;
    const send = () => countReady(count, { after, from, elapsed, firstRows, landing });

    if (after === PRODUCT_READY_AFTER.LAUNCH) afterFrameSettled(send);
    else send();
  }, [count, shown, landing, active, keptRows, splashGone, rowsDrawn]);
}

function useAppReadyCount(
  shown: boolean,
  landing: ProductLanding | undefined,
  rowsKept: boolean | undefined,
  failed: boolean,
): void {
  const inFront = useIsFocused();

  useLayoutEffect(() => {
    if (!inFront) return undefined;
    shiftClaims(1);

    return () => shiftClaims(-1);
  }, [inFront]);

  useReadyCount(inFront && shown, inFront ? landing : undefined, rowsKept, inFront && failed);
}

export const AppReadyCount = memo(function AppReadyCount({
  shown,
  landing,
  rowsKept,
  failed,
}: {
  readonly shown: boolean;
  readonly landing: ProductLanding | undefined;
  readonly rowsKept: boolean | undefined;
  readonly failed: boolean;
}): null {
  useAppReadyCount(shown, landing, rowsKept, failed);

  return null;
});

export function useAppReadyFallback(): void {
  const open = useSyncExternalStore(hearClaims, unclaimed);
  const [settled, settle] = useState(false);

  useEffect(() => {
    if (!open) {
      settle(false);

      return undefined;
    }

    const frame = requestAnimationFrame(() => settle(unclaimed()));

    return () => cancelAnimationFrame(frame);
  }, [open]);

  const shown = open && settled;

  useReadyCount(shown, shown ? PRODUCT_LANDING.OTHER : undefined, undefined, false);
}

export function useAppNotReadyCount(signedIn: boolean): void {
  const count = useHostCount();
  const client = useQueryClient();

  useEffect(() => {
    if (!signedIn || notReadyCounted || run.signedInAt !== undefined) return;

    if (sinceLaunch() === undefined) return;

    return atForeground(foregroundClock, launchForegroundAfter(NOT_READY_MS), () => {
      const state = appState.now();

      if (run.counted || notReadyCounted || state === undefined) return;
      notReadyCounted = true;
      const endMs = launchLeftFront() ? undefined : sinceLaunch();

      finishLaunchTrace(
        LAUNCH_TRACE_END.NOT_READY,
        endMs === undefined ? undefined : { endMs, activeMs: launchActiveAt() },
        heldOnTheWayToScreens(),
      );

      const rung = (ms: number | undefined) =>
        ms === undefined ? undefined : productLaunchSeconds(ms);

      const stood = rung(launchStood()?.ms);
      const native = rung(sinceProcessStart(0));
      const evaluated = rung(launchPhaseMs(LAUNCH_PHASE.EVALUATED));
      const committed = rung(launchPhaseMs(LAUNCH_PHASE.COMMITTED));
      const account = rung(launchPhaseMs(LAUNCH_PHASE.ACCOUNT));
      const local = rung(launchPhaseMs(LAUNCH_PHASE.LOCAL));
      const started = rung(launchPhaseMs(LAUNCH_PHASE.STARTED));
      const screens = rung(launchPhaseMs(LAUNCH_PHASE.SCREENS));
      const inbox = rung(launchPhaseMs(LAUNCH_PHASE.INBOX));
      const stages = stageRungs(rung);
      const activeAt = rung(launchActiveAt());

      rememberLaunchedBuild();
      count(PRODUCT_SURFACE_EVENT.APP_NOT_READY, {
        ...(stood === undefined ? undefined : { standing_seconds: stood }),
        ...(native === undefined ? undefined : { native_seconds: native }),
        ...(evaluated === undefined ? undefined : { evaluated_seconds: evaluated }),
        ...(committed === undefined ? undefined : { committed_seconds: committed }),
        ...(account === undefined ? undefined : { account_seconds: account }),
        ...(local === undefined ? undefined : { local_seconds: local }),
        ...(started === undefined ? undefined : { started_seconds: started }),
        ...(screens === undefined ? undefined : { screens_seconds: screens }),
        ...(inbox === undefined ? undefined : { inbox_seconds: inbox }),
        ...stages,
        ...(activeAt === undefined ? undefined : { active_seconds: activeAt }),
        deliveries: productSessionCountBucket(launchDelivered()),
        ...APP_BUILD,
        ready_after: launchLeftFront() ? PRODUCT_READY_AFTER.FRONT : PRODUCT_READY_AFTER.LAUNCH,
        inbox_read: inboxReadOf(state),
        tasks_read: tasksReadOf(state),
        workspaces_read: workspacesReadOf(state),
        ...launchMarks(undefined),
      });
    });
  }, [signedIn, count, client]);
}
