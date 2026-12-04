import { Scheduler } from "effect";

const BUDGET_MS = 8;

const GAP_MS = 1;

export interface BudgetedSchedulerSeams {
  readonly now: () => number;
  readonly microtask: (task: () => void) => void;
  readonly macrotask: (task: () => void) => () => void;
}

const PLATFORM_SEAMS: BudgetedSchedulerSeams = {
  now: () => performance.now(),
  microtask: (task) => queueMicrotask(task),
  macrotask: (task) => {
    const timer = setTimeout(task, 0);

    return () => clearTimeout(timer);
  },
};

export function budgetedScheduler(
  seams: BudgetedSchedulerSeams = PLATFORM_SEAMS,
): Scheduler.Scheduler {
  let stretchStartedAt = Number.NEGATIVE_INFINITY;
  let lastRanAt = Number.NEGATIVE_INFINITY;
  let running = 0;

  const run = (task: () => void): void => {
    running += 1;

    try {
      task();
    } finally {
      running -= 1;
      lastRanAt = seams.now();
    }
  };

  const dispatch = (task: () => void): (() => void) => {
    const now = seams.now();

    if (running === 0 && now - lastRanAt >= GAP_MS) stretchStartedAt = now;

    if (now - stretchStartedAt >= BUDGET_MS) {
      return seams.macrotask(() => {
        stretchStartedAt = seams.now();
        run(task);
      });
    }

    let canceled = false;
    seams.microtask(() => {
      if (!canceled) run(task);
    });

    return () => {
      canceled = true;
    };
  };

  return new Scheduler.MixedScheduler("async", dispatch);
}
