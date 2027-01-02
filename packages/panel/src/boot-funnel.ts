import {
  PRODUCT_FIRST_ROWS,
  PRODUCT_LANDING,
  PRODUCT_LOAD_WINDOW,
  PRODUCT_READY_AFTER,
  PRODUCT_SURFACE_EVENT,
  type ProductLanding,
  type ProductLoadWindow,
  type ProductLongTask,
  productElapsedSeconds,
  productLaunchSeconds,
  productLoadCount,
  productLoadMilliseconds,
  productResumeCounted,
  productReturnHeld,
  productSessionCountBucket,
} from "@repo/features/analytics";
import { launchReadStates } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect } from "react";
import { appPlatform } from "./app-platform.js";
import { appStateIn, onDocumentWritten } from "./use-app-state.js";

const NOT_READY_MS = 10_000;

const LAUNCH_WINDOW_MS = 180_000;

const RESUME_WINDOW_MS = 60_000;

export const BOOT_STAGE = {
  EVALUATED: "evaluated_seconds",
  STARTED: "started_seconds",
  STANDING: "standing_seconds",
  COMMITTED: "committed_seconds",
  ROWS_DRAWN: "rows_drawn_seconds",
} as const;

type BootStage = (typeof BOOT_STAGE)[keyof typeof BOOT_STAGE];

type DocumentStage = Exclude<BootStage, typeof BOOT_STAGE.ROWS_DRAWN>;

interface LongTaskWatch {
  readonly tasks: () => readonly ProductLongTask[];
  readonly stop: () => void;
}

interface SignIn {
  readonly at: number;
  left: boolean;
}

interface Boot {
  readonly client: QueryClient;
  readonly stages: Map<BootStage, number>;
  deliveries: number;
  leftFront: boolean;
  frontAt: number | undefined;
  counted: boolean;
  notReadyCounted: boolean;
  waiting: boolean;
  frontSince: number | undefined;
  frontMs: number;
  notReadyTimer: ReturnType<typeof setTimeout> | undefined;
  gated: boolean;
  signIn: SignIn | undefined;
  firstKept: boolean | undefined;
  landing: ProductLanding;
}

interface BootFunnelStart {
  readonly client: QueryClient;
  readonly evaluatedAt?: number;
  readonly hiddenBefore?: boolean;
}

let standing: Boot | undefined;

function inFront(): boolean {
  return document.visibilityState === "visible";
}

export function hiddenSinceNavigation(): boolean {
  return (
    !inFront() ||
    performance.getEntriesByType("visibility-state").some((entry) => entry.name === "hidden")
  );
}

function watchLongTasks(): LongTaskWatch | undefined {
  if (
    typeof PerformanceObserver === "undefined" ||
    !PerformanceObserver.supportedEntryTypes.includes("longtask")
  ) {
    return undefined;
  }

  const held: ProductLongTask[] = [];
  const observer = new PerformanceObserver((list) => held.push(...list.getEntries()));
  observer.observe({ type: "longtask", buffered: true });

  return {
    tasks: () => {
      held.push(...observer.takeRecords());

      return held;
    },
    stop: () => observer.disconnect(),
  };
}

interface LoadCount {
  readonly finish: (window: ProductLoadWindow) => void;
  readonly stop: () => void;
}

function countLaunchLoad(boot: Boot): LoadCount | undefined {
  const watch = boot.leftFront ? undefined : watchLongTasks();

  if (watch === undefined) return undefined;
  let counted = false;

  const finish = (window: ProductLoadWindow) => {
    if (counted) return;
    counted = true;
    const held = productReturnHeld(watch.tasks(), { from: 0, to: LAUNCH_WINDOW_MS });
    watch.stop();
    const cold = appStateIn(boot.client)?.tasks.coldReads;
    appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.LAUNCH_LOAD, {
      long_tasks: productLoadCount(held.count),
      long_task_ms: productLoadMilliseconds(held.ms),
      cold_reads: productLoadCount(cold?.count ?? 0),
      cold_read_ms: productLoadMilliseconds(cold?.drawMs ?? 0),
      load_window: window,
    });
  };

  return { finish, stop: watch.stop };
}

function countResumeLoad(boot: Boot, awayMs: number): LoadCount | undefined {
  const watch = watchLongTasks();

  if (watch === undefined) return undefined;
  const from = performance.now();
  const deliveredBefore = boot.deliveries;
  let counted = false;

  const stop = () => {
    clearTimeout(over);
    watch.stop();
  };

  const finish = (window: ProductLoadWindow) => {
    if (counted) return;
    counted = true;
    const held = productReturnHeld(watch.tasks(), { from, to: from + RESUME_WINDOW_MS });
    stop();
    appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.RESUME_LOAD, {
      long_tasks: productLoadCount(held.count),
      long_task_ms: productLoadMilliseconds(held.ms),
      longest_task_ms: productLoadMilliseconds(held.longest),
      deliveries: productSessionCountBucket(boot.deliveries - deliveredBefore),
      away_seconds: productElapsedSeconds(awayMs),
      load_window: window,
    });
  };

  const over = setTimeout(() => finish(PRODUCT_LOAD_WINDOW.WHOLE), RESUME_WINDOW_MS);

  return { finish, stop };
}

export function installBootFunnel({
  client,
  evaluatedAt = performance.now(),
  hiddenBefore = false,
}: BootFunnelStart): () => void {
  const leftFront = hiddenBefore || hiddenSinceNavigation();

  const boot: Boot = {
    client,
    stages: new Map([[BOOT_STAGE.EVALUATED, evaluatedAt]]),
    deliveries: 0,
    leftFront,
    frontAt: leftFront && inFront() ? performance.now() : undefined,
    counted: false,
    notReadyCounted: false,
    waiting: false,
    frontSince: inFront() ? (leftFront ? performance.now() : 0) : undefined,
    frontMs: 0,
    notReadyTimer: undefined,
    gated: false,
    signIn: undefined,
    firstKept: undefined,
    landing: PRODUCT_LANDING.OTHER,
  };

  standing = boot;

  const launching = countLaunchLoad(boot);

  const launchOver = setTimeout(
    () => launching?.finish(PRODUCT_LOAD_WINDOW.WHOLE),
    Math.max(0, LAUNCH_WINDOW_MS - performance.now()),
  );

  let wentAwayAt: number | undefined;
  let returning: LoadCount | undefined;

  const moved = () => {
    if (inFront()) {
      boot.frontAt = performance.now();
      boot.frontSince = boot.frontAt;
      timeNotReady(boot);

      if (wentAwayAt !== undefined) returning = countResumeLoad(boot, Date.now() - wentAwayAt);
      wentAwayAt = undefined;

      return;
    }

    if (boot.frontSince !== undefined) boot.frontMs += performance.now() - boot.frontSince;
    boot.frontSince = undefined;
    timeNotReady(boot);
    boot.leftFront = true;

    if (boot.signIn !== undefined) boot.signIn.left = true;
    launching?.finish(PRODUCT_LOAD_WINDOW.CUT_SHORT);
    returning?.finish(PRODUCT_LOAD_WINDOW.CUT_SHORT);
    returning = undefined;
    wentAwayAt = productResumeCounted(performance.now(), LAUNCH_WINDOW_MS) ? Date.now() : undefined;
  };

  document.addEventListener("visibilitychange", moved);

  const stopDeliveries = onDocumentWritten(client, () => {
    boot.deliveries += 1;
  });

  return () => {
    document.removeEventListener("visibilitychange", moved);
    stopDeliveries();
    clearTimeout(launchOver);
    launching?.stop();
    clearTimeout(boot.notReadyTimer);
    returning?.stop();

    if (standing === boot) standing = undefined;
  };
}

export function noteBootStage(stage: DocumentStage): void {
  if (standing !== undefined && !standing.stages.has(stage)) {
    standing.stages.set(stage, performance.now());
  }
}

function stageSeconds(boot: Boot, from: number) {
  return Object.fromEntries(
    [...boot.stages].map(([stage, at]) => [stage, productLaunchSeconds(Math.max(0, at - from))]),
  );
}

function countReady(boot: Boot): void {
  if (boot.counted || boot.gated) return;
  boot.counted = true;
  const now = performance.now();
  const { signIn } = boot;

  const first = {
    first_rows: boot.firstKept === true ? PRODUCT_FIRST_ROWS.KEPT : PRODUCT_FIRST_ROWS.FEED,
    landing: boot.landing,
  };

  if (signIn !== undefined) {
    if (signIn.left) return;
    appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.APP_READY, {
      launch_seconds: productLaunchSeconds(now - signIn.at),
      ready_after: PRODUCT_READY_AFTER.SIGN_IN,
      ...first,
    });

    return;
  }

  const from = boot.leftFront ? (boot.frontAt ?? now) : 0;
  boot.stages.set(BOOT_STAGE.ROWS_DRAWN, now);
  appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.APP_READY, {
    launch_seconds: productLaunchSeconds(now - from),
    ...stageSeconds(boot, from),
    deliveries: productSessionCountBucket(boot.deliveries),
    ready_after: boot.leftFront ? PRODUCT_READY_AFTER.FRONT : PRODUCT_READY_AFTER.LAUNCH,
    ...first,
  });
}

function countNotReady(boot: Boot): void {
  const state = appStateIn(boot.client);

  if (boot.counted || boot.notReadyCounted || state === undefined) return;
  boot.notReadyCounted = true;
  appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.APP_NOT_READY, {
    ...stageSeconds(boot, 0),
    deliveries: productSessionCountBucket(boot.deliveries),
    ready_after: boot.leftFront ? PRODUCT_READY_AFTER.FRONT : PRODUCT_READY_AFTER.LAUNCH,
    ...launchReadStates(state),
    landing: boot.landing,
  });
}

function timeNotReady(boot: Boot): void {
  clearTimeout(boot.notReadyTimer);

  if (!boot.waiting || boot.frontSince === undefined) return;
  const stood = boot.frontMs + performance.now() - boot.frontSince;
  boot.notReadyTimer = setTimeout(() => countNotReady(boot), Math.max(0, NOT_READY_MS - stood));
}

export function useBootRows(rows: HeldStanding): void {
  const shown = rows === HELD_STANDING.KEPT || rows === HELD_STANDING.LIVE;

  useEffect(() => {
    const boot = standing;

    if (boot === undefined || boot.counted || !shown) return undefined;
    boot.firstKept ??= rows === HELD_STANDING.KEPT;
    const frame = requestAnimationFrame(() => countReady(boot));

    return () => cancelAnimationFrame(frame);
  }, [shown, rows]);
}

export function useBootGate({
  gated,
  left,
  signedIn,
  landing,
}: {
  readonly gated: boolean;
  readonly left: boolean;
  readonly signedIn: boolean;
  readonly landing: ProductLanding;
}): void {
  useLayoutEffect(() => noteBootStage(BOOT_STAGE.COMMITTED), []);

  useLayoutEffect(() => {
    if (standing !== undefined) standing.landing = landing;
  }, [landing]);

  useLayoutEffect(() => {
    const boot = standing;

    if (boot === undefined) return;

    if (gated) {
      boot.gated = true;
      boot.counted = false;
      boot.signIn = undefined;
      boot.firstKept = undefined;
    } else if (boot.gated) {
      boot.gated = false;
      boot.signIn = { at: performance.now(), left: false };
    }
  }, [gated]);

  useLayoutEffect(() => {
    if (left && standing !== undefined) standing.counted = true;
  }, [left]);

  const waiting = signedIn && !gated && !left;

  useEffect(() => {
    const boot = standing;

    if (!waiting || boot === undefined || boot.counted || boot.signIn !== undefined) {
      return undefined;
    }

    boot.waiting = true;
    timeNotReady(boot);

    return () => {
      boot.waiting = false;
      clearTimeout(boot.notReadyTimer);
    };
  }, [waiting]);
}
