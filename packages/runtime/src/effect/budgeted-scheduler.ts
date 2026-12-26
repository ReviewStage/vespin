import { Scheduler } from "effect";

const BUDGET_MS = 8;

const GAP_MS = 1;

export function budgetedScheduler(): Scheduler.Scheduler {
  let stretchStartedAt = Number.NEGATIVE_INFINITY;
  let lastRanAt = Number.NEGATIVE_INFINITY;
  let running = 0;

  const run = (task: () => void): void => {
    running += 1;

    try {
      task();
    } finally {
      running -= 1;
      lastRanAt = performance.now();
    }
  };

  const dispatch = (task: () => void): (() => void) => {
    const now = performance.now();

    if (running === 0 && now - lastRanAt >= GAP_MS) stretchStartedAt = now;

    if (now - stretchStartedAt >= BUDGET_MS) {
      const timer = setTimeout(() => {
        stretchStartedAt = performance.now();
        run(task);
      }, 0);

      return () => clearTimeout(timer);
    }

    let canceled = false;
    queueMicrotask(() => {
      if (!canceled) run(task);
    });

    return () => {
      canceled = true;
    };
  };

  return new Scheduler.MixedScheduler("async", dispatch);
}
