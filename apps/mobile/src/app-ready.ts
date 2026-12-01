// app-ready.ts -- counts how long a launch, a sign-in's return, or a launch woken in the background once it came to the front, took to show the Inbox, once each, on a rung, as `app:ready`, and ends a launch's trace there; and where a launch stood that hadn't shown it by 10 s of its time in front, once, as `app:not_ready`.

import {
  PRODUCT_FIRST_ROWS,
  PRODUCT_READ_STATE,
  PRODUCT_READY_AFTER,
  PRODUCT_SURFACE_EVENT,
  type ProductLaunchSeconds,
  type ProductReadState,
  productLaunchSeconds,
  productSessionCountBucket,
} from "@repo/features/analytics";
import { LIVE_READ } from "@repo/features/live-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { atForeground } from "@repo/runtime/effect";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { finishLaunchTrace } from "./crash-reports.js";
import { crashReportsModule } from "./crash-reports-module.js";
import { appStateQuery } from "./host/app-state-query.js";
import { hostStateRootIn } from "./host/expo-file-system.js";
import { useHostCount } from "./host/host-provider.js";
import { launchBusyAccount } from "./host/launch-arguments.js";
import {
  hearLaunchPhases,
  LAUNCH_PHASE,
  type LaunchPhase,
  launchDelivered,
  launchPhaseMs,
  launchPhasesReached,
  launchStood,
  sinceLaunch,
} from "./launch-phases.js";
import {
  foregroundClock,
  launchActiveAt,
  launchForegroundAfter,
  launchFrontAt,
  launchLeftFront,
} from "./launch-state.js";

/** How long of a launch's time in front, from its start, its Inbox may take to show before the launch counts where it stands (`app:not_ready`). */
const NOT_READY_MS = 10_000;

/** Whether this launch has counted, or let go of, its first Inbox, which it does once. */
let counted = false;

/** Whether this launch has counted where it stood without its Inbox, which it does once. */
let notReadyCounted = false;

/** Whether the rows the Inbox first showed this launch were the phone's kept ones, read at the first commit that showed any; none before. */
let firstShownKept: boolean | undefined;

/** How long after the launch's start the Inbox first showed its answer (`sinceLaunch`), read at the first commit that showed it; none before. */
let firstShownAt: number | undefined;

/** When the last sign-in returned with an account, by `performance.now()`, which the Inbox it shows is timed from; none for a launch signed in already. */
let signedInAt: number | undefined;

/** Whether the app went to the background after that sign-in returned, so its wait would hold time nobody sat through. */
let leftSinceSignIn = false;

/** Stops watching for the background since the sign-in; nothing while none is watched. */
let stopWatching: () => void = () => undefined;

/** Where a busy-account launch also writes its `app:ready` rungs, beside the answers it was served, for the rig to read. */
const RIG_READY_FILE = `file://${hostStateRootIn(Paths.document.uri)}/busy-account/app-ready.json`;

/** Where a busy-account launch writes each phase as it reaches it, in milliseconds since its start, for the rig to read (`scripts/busy-account.sh`): the Inbox's catch-up stages among them, which come after `app:ready` counts where the kept rows drew first. */
const RIG_STAGES_FILE = `file://${hostStateRootIn(Paths.document.uri)}/busy-account/launch-stages.json`;

// Note that the phases are written again as each is reached rather than once, so a stage reached after the launch counted still reaches the rig.
if (launchBusyAccount()) {
  hearLaunchPhases(() => {
    new File(RIG_STAGES_FILE).writeSync(JSON.stringify(launchPhasesReached()));
  });
}

/**
 * When React Native's own start was, in epoch milliseconds, from one reading
 * of the wall clock taken beside the monotonic time since that start, as this
 * module is first evaluated; none where the runtime keeps no start. Note that
 * it's read once, early, rather than when the launch counts, because a step
 * of the wall clock in between would otherwise pass straight into a time
 * measured from the process's start.
 */
const LAUNCH_STARTED_AT = (() => {
  const since = sinceLaunch();

  return since === undefined ? undefined : Date.now() - since;
})();

/** The build number this build was released as (`CFBundleVersion`), which a rung of the launch is read beside; none where the build names none. */
const BUILD_NUMBER = Constants.expoConfig?.ios?.buildNumber;

/**
 * The launch's stages between its local copy and its Inbox's first grouping,
 * each on the rung `rung` gives where it was reached: the kept collections
 * opened, the document first telling the Inbox kept, the kept rows first
 * read, the first Inbox items read sent and answered, and each step of the
 * account gate's opening ended, so both counts say whether a slow Inbox
 * waited on the disk, the host, the service, or a gate step that never ended.
 */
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

/** Where the Inbox's first read stands in `state`: its rows drawn from what the phone kept, the service's answer, failed, or none yet. */
function inboxReadOf(state: AppStateSnapshot): ProductReadState {
  const read = state[LIVE_READ.INBOX_ITEMS];

  if (read.failed === true) return PRODUCT_READ_STATE.FAILED;

  if (read.rows === undefined) return PRODUCT_READ_STATE.OUT;

  return read.kept === true ? PRODUCT_READ_STATE.KEPT : PRODUCT_READ_STATE.ANSWERED;
}

/** Where the task list's first read stands in `state`: drawn from the phone's kept rows while its read is still out, answered, failed, or none yet. */
function tasksReadOf(state: AppStateSnapshot): ProductReadState {
  const { listStatus, listed } = state.tasks;

  if (listStatus === TASKS_READ.FAILED) return PRODUCT_READ_STATE.FAILED;

  if (listStatus === TASKS_READ.READY) return PRODUCT_READ_STATE.ANSWERED;

  return listed === true ? PRODUCT_READ_STATE.KEPT : PRODUCT_READ_STATE.OUT;
}

/** Where the workspaces' first read stands in `state`: those the phone kept held while it is still out, answered, failed, or none yet. */
function workspacesReadOf(state: AppStateSnapshot): ProductReadState {
  const { workspacesStatus, workspaces } = state.tasks;

  if (workspacesStatus === TASKS_READ.FAILED) return PRODUCT_READ_STATE.FAILED;

  if (workspacesStatus === TASKS_READ.READY) return PRODUCT_READ_STATE.ANSWERED;

  return workspaces.length > 0 ? PRODUCT_READ_STATE.KEPT : PRODUCT_READ_STATE.OUT;
}

/**
 * How long after this process started a moment `ms` after React Native's own
 * start was, in milliseconds; none where the process's start can't be read,
 * as in a build whose native half predates `processStartedAt`. Note that
 * React Native marks its start just before Hermes runs the bundle
 * (`sinceLaunch`), seconds into a cold launch a person already waited
 * through, so the kernel's start of the process is added in front of it.
 */
function sinceProcessStart(ms: number): number | undefined {
  const startedAt = LAUNCH_STARTED_AT;

  try {
    const processAt = crashReportsModule.processStartedAt();

    return startedAt === undefined || processAt === null
      ? undefined
      : ms + Math.max(0, startedAt - processAt);
  } catch {
    return undefined;
  }
}

/**
 * Notes that a sign-in returned with an account, so the Inbox it shows is
 * counted again, timed from now rather than from the launch. Note that a
 * launch signed out waits through the system's sign-in sheet, whose time
 * no launch count could hold, and that the first Inbox after a sign-in is
 * a whole read, never kept rows, which is the wait this times.
 */
export function noteSignedIn(): void {
  stopWatching();
  signedInAt = performance.now();
  leftSinceSignIn = false;
  counted = false;
  firstShownKept = undefined;
  firstShownAt = undefined;

  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "background") leftSinceSignIn = true;
  });

  stopWatching = () => {
    subscription.remove();
    stopWatching = () => undefined;
  };
}

/**
 * Counts, once a launch, the time from React Native's start to the first
 * commit in which the Inbox shows the feed's answer, its rows or that it
 * holds none, as `app:ready` with that time on a rung of
 * `productLaunchSeconds`, and beside it, on the same rungs, when the launch
 * reached each of its phases (`launch-phases.ts`), and on a count's rungs
 * how many documents the host wrote before it, so a slow launch says where
 * its time went: never how many rows, which threads, or a time itself.
 * Note that the rows the current scope lists aren't asked for, since an
 * account whose Open scope is empty would never count. A launch that began
 * in the background, a push or a Live Activity's wake, or went there before
 * the Inbox answered, is timed from when the app last came to the front
 * (`launchFrontAt`), and each of its phases too, one reached while away on
 * the first rung, since a wait from the launch would hold time nobody sat
 * through; it's marked so (`ready_after` front). After a sign-in
 * (`noteSignedIn`) it counts once more, timed from the sign-in's return and
 * marked so. A launch is counted to the first commit that showed the Inbox
 * even where the app came active only later, as one a system alert covered
 * does, since the wait behind the alert is none of the launch's: when the
 * app first came active is counted beside it, on the same rungs
 * (`active_seconds`).
 */
export function useAppReadyCount(shown: boolean): void {
  const count = useHostCount();

  // Note that the splash's going is read as the launch's screens phase, which it notes as it goes (`splash.ts`).
  const splashGone = useSyncExternalStore(
    hearLaunchPhases,
    () => launchPhaseMs(LAUNCH_PHASE.SCREENS) !== undefined,
  );

  // Note that the Inbox's rows are read as the phone's kept ones while the host marks them so, until the service's first answer takes their place.
  const { data: keptRows = false } = useQuery({
    ...appStateQuery,
    select: (state) => state[LIVE_READ.INBOX_ITEMS].kept === true,
  });

  // Note that a launch from a tap can read `inactive` while iOS finishes launching it, as kept rows draw, so the count waits for the app to come active rather than letting the launch go.
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setActive(state === "active"),
    );

    // Note that the state is read again once subscribed, since the app can come active between the first render and this effect, and the listener never replays it.
    setActive(AppState.currentState === "active");

    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (counted || !shown) return;
    // Note that the rows' source is read at the first commit that shows them, since the service's answer can take the kept rows' place before the app comes active and counts.
    firstShownKept ??= keptRows;
    firstShownAt ??= sinceLaunch();

    const after =
      signedInAt !== undefined
        ? PRODUCT_READY_AFTER.SIGN_IN
        : launchLeftFront()
          ? PRODUCT_READY_AFTER.FRONT
          : PRODUCT_READY_AFTER.LAUNCH;

    if (after === PRODUCT_READY_AFTER.SIGN_IN && leftSinceSignIn) {
      counted = true;
      stopWatching();

      return;
    }

    // Note that the state is read again here, since the app can go inactive after the render this effect belongs to, before its change lands.
    if (!active || AppState.currentState !== "active") return;

    // Note that a launch counts once its splash has gone, still timed to the commit that first showed the Inbox, since the splash goes a frame or more after the Inbox's first rows (`splash.ts`), and a count before it would carry no screens rung.
    if (after === PRODUCT_READY_AFTER.LAUNCH && !splashGone) return;
    // Note that a launch timed from the front waits until the front is noted, which the launch's own watch does before this one hears the change.
    const from = after === PRODUCT_READY_AFTER.FRONT ? launchFrontAt() : 0;

    if (from === undefined) return;
    counted = true;
    stopWatching();
    const sinceStart = sinceLaunch();

    // Note that a launch that waited in front is timed to its first commit that showed the Inbox, whenever it came active, and one timed from the front to when it counts, the Inbox already shown or not.
    const elapsed =
      signedInAt !== undefined
        ? performance.now() - signedInAt
        : after === PRODUCT_READY_AFTER.LAUNCH
          ? firstShownAt
          : sinceStart === undefined
            ? undefined
            : sinceStart - from;

    if (elapsed === undefined) return;

    // Note that the host's start and each phase are said for a launch alone, since a sign-in's wait begins long after them, and one reached before the front is the first rung.
    const sinceFront = (ms: number | undefined) =>
      after === PRODUCT_READY_AFTER.SIGN_IN || ms === undefined
        ? undefined
        : Math.max(0, ms - from);

    const stood = sinceFront(launchStood()?.ms);
    const phase = (reachedPhase: LaunchPhase) => sinceFront(launchPhaseMs(reachedPhase));

    const evaluated = phase(LAUNCH_PHASE.EVALUATED);
    const account = phase(LAUNCH_PHASE.ACCOUNT);
    const local = phase(LAUNCH_PHASE.LOCAL);
    const started = phase(LAUNCH_PHASE.STARTED);
    const screens = phase(LAUNCH_PHASE.SCREENS);
    const inbox = phase(LAUNCH_PHASE.INBOX);

    const stages = stageRungs((ms) => {
      const since = sinceFront(ms);

      return since === undefined ? undefined : productLaunchSeconds(since);
    });

    const activeAt = after === PRODUCT_READY_AFTER.LAUNCH ? launchActiveAt() : undefined;

    // Note that a launch that waited in front is also timed from its process's start, which React Native's own start comes seconds after.
    const fromProcess =
      after === PRODUCT_READY_AFTER.LAUNCH ? sinceProcessStart(elapsed) : undefined;

    // Note that only a launch that waited in front ends its trace, since one timed from the front or a sign-in waited from elsewhere.
    if (after === PRODUCT_READY_AFTER.LAUNCH) finishLaunchTrace(elapsed, activeAt);

    // Note that a busy-account launch also writes its rungs in milliseconds beside the answers it was served, for the rig to read (`scripts/busy-account.sh`), since the stub counts nothing.
    if (launchBusyAccount()) {
      new File(RIG_READY_FILE).writeSync(
        JSON.stringify({
          launch_ms: elapsed,
          process_ms: fromProcess,
          local_ms: local,
          started_ms: started,
          screens_ms: screens,
          inbox_ms: inbox,
          kept_rows_ms: phase(LAUNCH_PHASE.KEPT_ROWS),
          active_ms: activeAt,
          first_rows: firstShownKept ? PRODUCT_FIRST_ROWS.KEPT : PRODUCT_FIRST_ROWS.FEED,
        }),
      );
    }

    count(PRODUCT_SURFACE_EVENT.APP_READY, {
      launch_seconds: productLaunchSeconds(elapsed),
      ...(fromProcess === undefined
        ? undefined
        : { process_seconds: productLaunchSeconds(fromProcess) }),
      ...(evaluated === undefined
        ? undefined
        : { evaluated_seconds: productLaunchSeconds(evaluated) }),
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
      ...(stood === undefined ? undefined : { standing_seconds: productLaunchSeconds(stood) }),
      ...(BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER }),
      first_rows: firstShownKept ? PRODUCT_FIRST_ROWS.KEPT : PRODUCT_FIRST_ROWS.FEED,
      ready_after: after,
    });
  }, [count, shown, active, keptRows, splashGone]);
}

/**
 * Counts, once a launch already signed in, where it stood 10 s of its time
 * in front after its start (`launch-state.ts`'s foreground clock, so a
 * launch woken in the background counts from its coming to the front, not
 * the minutes it waited suspended) if its Inbox hadn't shown the feed's
 * answer by then
 * (`useAppReadyCount`), as `app:not_ready`: each phase it had reached and
 * when, on `app:ready`'s rungs, how many documents the host wrote, whether
 * it left the front, and where the Inbox's, the task list's, and the
 * workspaces' first reads stood (`PRODUCT_READ_STATE`), so a launch that
 * never counts `app:ready` still says what it waited on. Never a row, a
 * thread, or a time itself. Note that the document is read from the query's
 * cache when the 10 s are up, rather than selected, so the screen that
 * holds this count draws again for none of the host's deliveries.
 */
export function useAppNotReadyCount(signedIn: boolean): void {
  const count = useHostCount();
  const client = useQueryClient();

  useEffect(() => {
    // Note that a sign-in after the launch has its own wait, which `app:ready` times from its return.
    if (!signedIn || notReadyCounted || signedInAt !== undefined) return;

    if (sinceLaunch() === undefined) return;

    return atForeground(foregroundClock, launchForegroundAfter(NOT_READY_MS), () => {
      const state = client.getQueryData(appStateQuery.queryKey);

      if (counted || notReadyCounted || state === undefined) return;
      notReadyCounted = true;

      const rung = (ms: number | undefined) =>
        ms === undefined ? undefined : productLaunchSeconds(ms);

      const stood = rung(launchStood()?.ms);
      const evaluated = rung(launchPhaseMs(LAUNCH_PHASE.EVALUATED));
      const account = rung(launchPhaseMs(LAUNCH_PHASE.ACCOUNT));
      const local = rung(launchPhaseMs(LAUNCH_PHASE.LOCAL));
      const started = rung(launchPhaseMs(LAUNCH_PHASE.STARTED));
      const screens = rung(launchPhaseMs(LAUNCH_PHASE.SCREENS));
      const inbox = rung(launchPhaseMs(LAUNCH_PHASE.INBOX));
      const stages = stageRungs(rung);
      const activeAt = rung(launchActiveAt());

      count(PRODUCT_SURFACE_EVENT.APP_NOT_READY, {
        ...(stood === undefined ? undefined : { standing_seconds: stood }),
        ...(evaluated === undefined ? undefined : { evaluated_seconds: evaluated }),
        ...(account === undefined ? undefined : { account_seconds: account }),
        ...(local === undefined ? undefined : { local_seconds: local }),
        ...(started === undefined ? undefined : { started_seconds: started }),
        ...(screens === undefined ? undefined : { screens_seconds: screens }),
        ...(inbox === undefined ? undefined : { inbox_seconds: inbox }),
        ...stages,
        ...(activeAt === undefined ? undefined : { active_seconds: activeAt }),
        deliveries: productSessionCountBucket(launchDelivered()),
        ...(BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER }),
        ready_after: launchLeftFront() ? PRODUCT_READY_AFTER.FRONT : PRODUCT_READY_AFTER.LAUNCH,
        inbox_read: inboxReadOf(state),
        tasks_read: tasksReadOf(state),
        workspaces_read: workspacesReadOf(state),
      });
    });
  }, [signedIn, count, client]);
}
