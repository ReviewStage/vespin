import {
  PRODUCT_LOAD_WINDOW,
  type PRODUCT_SURFACE_EVENT,
  type ProductEventPropertiesFor,
  type ProductLoadWindow,
  type ProductLongTask,
  productElapsedSeconds,
  productLagMilliseconds,
  productLoadCount,
  productLoadMilliseconds,
  productReturnHeld,
  productSessionCountBucket,
} from "@repo/features/analytics";
import { AppState } from "react-native";
import type { AppReturn } from "./app-returns-module.js";
import { launchDelivered } from "./launch-phases.js";
import { hearLiveSteps, LIVE_STEP } from "./live-steps.js";

export const RESUME_WINDOW_MS = 60_000;

export type ResumeLoad = ProductEventPropertiesFor<typeof PRODUCT_SURFACE_EVENT.RESUME_LOAD>;

interface Returning {
  readonly at: number;
  readonly awayMs: number;
  readonly returns: number;
  readonly deliveredBefore: number;
  readonly watch: PerformanceObserver;
  readonly tasks: ProductLongTask[];
  readonly over: ReturnType<typeof setTimeout>;
  answered: boolean;
  reconnectMs: number | undefined;
  freshMs: number | undefined;
}

type LastReturn = () => AppReturn | null;

function returnAfter(lastReturn: LastReturn, returns: number) {
  const last = lastReturn();

  return last === null || last.returns <= returns
    ? undefined
    : { returns: last.returns, awayMs: last.awayMs, at: performance.now() - last.sinceMs };
}

function tasksOf(entries: readonly PerformanceEntry[]): readonly ProductLongTask[] {
  return entries.map((entry) => ({ startTime: entry.startTime, duration: entry.duration }));
}

export function watchResumeLoads(
  lastReturn: LastReturn,
  count: (load: ResumeLoad) => void,
): () => void {
  let returning: Returning | undefined;
  let returns = lastReturn()?.returns ?? 0;

  const finish = (window: ProductLoadWindow) => {
    const done = returning;

    if (done === undefined) return;
    returning = undefined;
    clearTimeout(done.over);
    done.tasks.push(...tasksOf(done.watch.takeRecords()));
    done.watch.disconnect();
    const cameBack = returnAfter(lastReturn, done.returns)?.at;

    const held = productReturnHeld(done.tasks, {
      from: done.at,
      to: done.at + RESUME_WINDOW_MS,
      cameBack,
    });

    count({
      long_tasks: productLoadCount(held.count),
      long_task_ms: productLoadMilliseconds(held.ms),
      longest_task_ms: productLoadMilliseconds(held.longest),
      deliveries: productSessionCountBucket(launchDelivered() - done.deliveredBefore),
      away_seconds: productElapsedSeconds(done.awayMs),
      load_window: cameBack === undefined ? window : PRODUCT_LOAD_WINDOW.CUT_SHORT,
      ...(done.reconnectMs !== undefined && {
        reconnect_ms: productLagMilliseconds(done.reconnectMs),
      }),
      ...(done.freshMs !== undefined && { fresh_ms: productLagMilliseconds(done.freshMs) }),
    });
  };

  const begin = () => {
    const told = returnAfter(lastReturn, returns);

    if (told === undefined) return;
    finish(PRODUCT_LOAD_WINDOW.CUT_SHORT);
    returns = told.returns;
    const tasks: ProductLongTask[] = [];
    const watch = new PerformanceObserver((list) => tasks.push(...tasksOf(list.getEntries())));
    watch.observe({ type: "longtask", buffered: true });

    returning = {
      ...told,
      deliveredBefore: launchDelivered(),
      watch,
      tasks,
      over: setTimeout(
        () => finish(PRODUCT_LOAD_WINDOW.WHOLE),
        Math.max(0, told.at + RESUME_WINDOW_MS - performance.now()),
      ),
      answered: false,
      reconnectMs: undefined,
      freshMs: undefined,
    };
  };

  const stopSteps = hearLiveSteps((step) => {
    if (returning === undefined) return;

    if (returning.reconnectMs !== undefined && returning.freshMs !== undefined) return;

    if (returnAfter(lastReturn, returning.returns) !== undefined) return;
    const sinceReturn = performance.now() - returning.at;

    if (sinceReturn >= RESUME_WINDOW_MS) return;

    if (step === LIVE_STEP.CONNECTED) returning.reconnectMs ??= sinceReturn;
    else if (step === LIVE_STEP.ANSWERED) returning.answered = true;
    else if (returning.answered) returning.freshMs ??= sinceReturn;
  });

  const change = AppState.addEventListener("change", (next) => {
    if (next === "background") finish(PRODUCT_LOAD_WINDOW.CUT_SHORT);
    else if (next === "active") begin();
  });

  return () => {
    change.remove();
    stopSteps();

    if (returning === undefined) return;
    clearTimeout(returning.over);
    returning.watch.disconnect();
    returning = undefined;
  };
}
