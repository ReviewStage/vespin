import {
  PRODUCT_SURFACE_EVENT,
  PRODUCT_TASK_AFTER,
  type ProductLongTask,
  type ProductTaskAfter,
  productElapsedSeconds,
  productLoadCount,
  productLoadMilliseconds,
  productReturnHeld,
} from "@repo/features/analytics";
import { useEffect } from "react";
import { AppState } from "react-native";
import { appReturnsModule } from "./app-returns-module.js";
import { useHostCount } from "./host/host-provider.js";
import { APP_BUILD } from "./installed-build.js";
import { launchLoadWindowEnd } from "./launch-load.js";
import { stepOfTask } from "./task-steps.js";

interface SteadyTask extends ProductLongTask {
  readonly after: ProductTaskAfter;
}

interface Stretch {
  readonly from: number;
  readonly returns: number;
  readonly tasks: SteadyTask[];
  readonly watch: PerformanceObserver;
}

function steadyTasks(entries: readonly PerformanceEntry[]): readonly SteadyTask[] {
  return entries.map(({ startTime, duration }) => ({
    startTime,
    duration,
    after: stepOfTask({ startTime, duration }),
  }));
}

function returnsNow(): number {
  return appReturnsModule.lastReturn()?.returns ?? 0;
}

function leftAtEvenIfSuspendedFirst(returns: number): number {
  const now = performance.now();
  const last = appReturnsModule.lastReturn();

  return last !== null && last.returns > returns ? now - last.sinceMs - last.awayMs : now;
}

export function useSteadyLoadCount(): void {
  const count = useHostCount();

  useEffect(() => {
    let stretch: Stretch | undefined;

    const begin = () => {
      if (stretch !== undefined) return;
      const tasks: SteadyTask[] = [];

      const watch = new PerformanceObserver((list) =>
        tasks.push(...steadyTasks(list.getEntries())),
      );

      watch.observe({ type: "longtask" });

      stretch = {
        from: Math.max(performance.now(), launchLoadWindowEnd()),
        returns: returnsNow(),
        tasks,
        watch,
      };
    };

    const finish = () => {
      const done = stretch;

      if (done === undefined) return;
      stretch = undefined;
      const heard = [...done.tasks, ...steadyTasks(done.watch.takeRecords())];
      done.watch.disconnect();
      const to = leftAtEvenIfSuspendedFirst(done.returns);

      if (to <= done.from) return;
      const span = { from: done.from, to, cameBack: to };

      const tasks = heard.filter(
        (task) => task.startTime >= done.from && task.startTime + task.duration <= to,
      );

      const held = productReturnHeld(tasks, span);

      const heldAfter = (after: ProductTaskAfter) =>
        productReturnHeld(
          tasks.filter((task) => task.after === after),
          span,
        );

      const longest = tasks.find((task) => task.duration === held.longest);

      count(PRODUCT_SURFACE_EVENT.STEADY_LOAD, {
        elapsed_seconds: productElapsedSeconds(to - done.from),
        long_tasks: productLoadCount(held.count),
        long_task_ms: productLoadMilliseconds(held.ms),
        longest_task_ms: productLoadMilliseconds(held.longest),
        longest_after: longest?.after ?? PRODUCT_TASK_AFTER.NONE,
        tap_task_ms: productLoadMilliseconds(heldAfter(PRODUCT_TASK_AFTER.TAP).ms),
        key_task_ms: productLoadMilliseconds(heldAfter(PRODUCT_TASK_AFTER.KEY).ms),
        delivery_task_ms: productLoadMilliseconds(heldAfter(PRODUCT_TASK_AFTER.DELIVERY).ms),
        ...APP_BUILD,
      });
    };

    if (AppState.currentState === "active") begin();

    const change = AppState.addEventListener("change", (next) => {
      if (next === "active") begin();
      else if (next === "background") finish();
    });

    return () => {
      change.remove();
      stretch?.watch.disconnect();
    };
  }, [count]);
}
