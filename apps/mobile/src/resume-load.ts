import {
  PRODUCT_LOAD_WINDOW,
  PRODUCT_SURFACE_EVENT,
  type ProductLoadWindow,
  type ProductLongTask,
  productElapsedSeconds,
  productLoadCount,
  productLoadMilliseconds,
  productResumeCounted,
  productReturnHeld,
  productSessionCountBucket,
} from "@repo/features/analytics";
import { useEffect } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { appReturnsModule } from "./app-returns-module.js";
import { recordResume } from "./crash-reports.js";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD } from "./installed-build.js";
import { launchLoadWindowEnd } from "./launch-load.js";
import { launchDelivered } from "./launch-phases.js";
import { watchResumes } from "./resume-trace.js";

const RESUME_WINDOW_MS = 60_000;

interface Returning {
  readonly at: number;
  readonly awayMs: number;
  readonly returns: number;
  readonly deliveredBefore: number;
  readonly watch: PerformanceObserver;
  readonly tasks: ProductLongTask[];
  readonly over: ReturnType<typeof setTimeout>;
}

function lastReturn():
  | { readonly returns: number; readonly awayMs: number; readonly at: number }
  | undefined {
  const last = appReturnsModule.lastReturn();

  return last === null
    ? undefined
    : { returns: last.returns, awayMs: last.awayMs, at: performance.now() - last.sinceMs };
}

function tasksOf(entries: readonly PerformanceEntry[]): readonly ProductLongTask[] {
  return entries.map((entry) => ({ startTime: entry.startTime, duration: entry.duration }));
}

export function useResumeTrace(): void {
  useEffect(() => watchResumes(() => appReturnsModule.lastReturn(), recordResume), []);
}

export function useResumeLoadCount(): void {
  const count = useHostCount();

  useEffect(() => {
    let wentAwayAt: number | undefined;
    let returning: Returning | undefined;
    let seenReturns = 0;

    const finish = (window: ProductLoadWindow) => {
      const done = returning;

      if (done === undefined) return;
      returning = undefined;
      clearTimeout(done.over);
      done.tasks.push(...tasksOf(done.watch.takeRecords()));
      done.watch.disconnect();

      const last = lastReturn();
      const cameBack = last !== undefined && last.returns > done.returns ? last.at : undefined;

      const held = productReturnHeld(done.tasks, {
        from: done.at,
        to: done.at + RESUME_WINDOW_MS,
        cameBack,
      });

      count(PRODUCT_SURFACE_EVENT.RESUME_LOAD, {
        long_tasks: productLoadCount(held.count),
        long_task_ms: productLoadMilliseconds(held.ms),
        longest_task_ms: productLoadMilliseconds(held.longest),
        deliveries: productSessionCountBucket(launchDelivered() - done.deliveredBefore),
        away_seconds: productElapsedSeconds(done.awayMs),
        load_window: window,
        ...APP_BUILD,
      });
    };

    const begin = (awayMs: number) => {
      const last = lastReturn();
      const told = last !== undefined && last.returns > seenReturns ? last : undefined;

      if (told !== undefined) seenReturns = told.returns;
      const tasks: ProductLongTask[] = [];
      const watch = new PerformanceObserver((list) => tasks.push(...tasksOf(list.getEntries())));

      watch.observe({ type: "longtask", buffered: true });
      const at = told?.at ?? performance.now();

      const over = setTimeout(
        () => finish(PRODUCT_LOAD_WINDOW.WHOLE),
        Math.max(0, at + RESUME_WINDOW_MS - performance.now()),
      );

      returning = {
        at,
        awayMs: told?.awayMs ?? awayMs,
        returns: told?.returns ?? seenReturns,
        deliveredBefore: launchDelivered(),
        watch,
        tasks,
        over,
      };
    };

    const change = AppState.addEventListener("change", (next: AppStateStatus) => {
      if (next === "background") {
        finish(PRODUCT_LOAD_WINDOW.CUT_SHORT);
        wentAwayAt = productResumeCounted(performance.now(), launchLoadWindowEnd())
          ? Date.now()
          : undefined;

        return;
      }

      if (next !== "active" || wentAwayAt === undefined) return;
      const awayMs = Date.now() - wentAwayAt;
      wentAwayAt = undefined;
      begin(awayMs);
    });

    return () => {
      change.remove();

      if (returning === undefined) return;
      clearTimeout(returning.over);
      returning.watch.disconnect();
    };
  }, [count]);
}
