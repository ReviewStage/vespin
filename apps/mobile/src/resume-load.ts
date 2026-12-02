// resume-load.ts -- counts each return from the background by its first minute, once a return, as `resume:load`: how many times the JS thread was held over 50 ms, for how long in all and at most, how many documents the host delivered to the screens meanwhile, and how long the app was away, each on a rung, the return timed as UIKit told it; never what ran or what was delivered.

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
import Constants from "expo-constants";
import { useEffect } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { appReturnsModule } from "./app-returns-module.js";
import { useHostCount } from "./host/host-provider.js";
import { launchLoadWindowEnd } from "./launch-load.js";
import { launchDelivered } from "./launch-phases.js";

/** How long after a return its load is counted over: past the catch-up a return reads, which held every touch for seconds on a busy account. */
const RESUME_WINDOW_MS = 60_000;

/** The build number this build was released as (`CFBundleVersion`), which a return is read beside; none where the build names none. */
const BUILD_NUMBER = Constants.expoConfig?.ios?.buildNumber;

/** A return being counted: when it came back, on the performance clock, and how long it was away, which of UIKit's returns it is, the deliveries before it, and the long tasks heard since. */
interface Returning {
  readonly at: number;
  readonly awayMs: number;
  readonly returns: number;
  readonly deliveredBefore: number;
  readonly watch: PerformanceObserver;
  readonly tasks: ProductLongTask[];
  readonly over: ReturnType<typeof setTimeout>;
}

/** The app's last return as UIKit told it: which it is, how long the app was away, and the moment it came back on the performance clock; none before the first. */
function lastReturn():
  | { readonly returns: number; readonly awayMs: number; readonly at: number }
  | undefined {
  const last = appReturnsModule.lastReturn();

  return last === null
    ? undefined
    : { returns: last.returns, awayMs: last.awayMs, at: performance.now() - last.sinceMs };
}

/** Each long task of `entries` as a window holds it. */
function tasksOf(entries: readonly PerformanceEntry[]): readonly ProductLongTask[] {
  return entries.map((entry) => ({ startTime: entry.startTime, duration: entry.duration }));
}

/**
 * Counts each return from the background once, as `resume:load`, over its
 * first `RESUME_WINDOW_MS`, or until the app goes back to the background,
 * which marks it cut short: the long tasks React Native reported since the
 * return (`longtask`, each a stretch of 50 ms or more with no chance to
 * yield), their time in all and the longest, the documents the host
 * delivered to the screens meanwhile (`launchDelivered`), and how long the
 * app was away. A return from a trip away that began inside the launch's
 * own load window counts nothing, since `launch:load` already holds it.
 * Note that when the app came back and how long it was away are read as
 * UIKit told them (`modules/app-returns/`), because `AppState`'s events
 * wait behind a task holding the JavaScript thread: a task running as the
 * app left is suspended with it and ends only once it is back, so both
 * events were heard at once, the trip read as none, and the task as long as
 * the trip. Such a task is left out of its window (`productReturnHeld`).
 */
export function useResumeLoadCount(): void {
  const count = useHostCount();

  useEffect(() => {
    let wentAwayAt: number | undefined;
    let returning: Returning | undefined;
    /** How many of UIKit's returns a window began on, so a return read again is told from a newer one. */
    let seenReturns = 0;

    const finish = (window: ProductLoadWindow) => {
      const done = returning;

      if (done === undefined) return;
      returning = undefined;
      clearTimeout(done.over);
      // Note that a long task the observer still holds is taken before counting, because React Native hands them over at idle priority, after the very event that ends the window.
      done.tasks.push(...tasksOf(done.watch.takeRecords()));
      done.watch.disconnect();

      // Note that where the app already came back from a later trip away, as a window cut short by a task the trip suspended is heard to end only after it, the window ends at that return.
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
        ...(BUILD_NUMBER === undefined ? undefined : { app_build: BUILD_NUMBER }),
      });
    };

    /** Opens a return's window, timed by UIKit's return where it told a newer one, and by this event where it told none, as `awayMs` reads it. */
    const begin = (awayMs: number) => {
      const last = lastReturn();
      const told = last !== undefined && last.returns > seenReturns ? last : undefined;

      if (told !== undefined) seenReturns = told.returns;
      const tasks: ProductLongTask[] = [];
      const watch = new PerformanceObserver((list) => tasks.push(...tasksOf(list.getEntries())));

      // Note that the tasks React Native held before the observer are read too, as a return heard late came back before its event ran; one begun before the return is left out as the window is counted.
      watch.observe({ type: "longtask", buffered: true });
      const at = told?.at ?? performance.now();

      // Note that the window closes a minute after the return UIKit told, not after this event, which may have waited behind a task.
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
        // Note that a trip away that began inside the launch's own load window is the launch's, so its return is never counted as a resume.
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

    // Note that a return still being counted as the root goes counts nothing, since its minute was never seen whole or cut short by leaving.
    return () => {
      change.remove();

      if (returning === undefined) return;
      clearTimeout(returning.over);
      returning.watch.disconnect();
    };
  }, [count]);
}
