/**
 * budgeted-scheduler.ts -- an Effect scheduler whose yields stay microtasks until the thread has run past a budget, then hop to a macrotask so the event loop takes its turn.
 *
 * Effect's default scheduler (`MixedScheduler`) resumes a yielded fiber, on
 * `Effect.yieldNow` and on its automatic yield every 2,048 ops, through
 * `setImmediate`, which is a macrotask in Node. React Native's bridgeless
 * runtime shims `setImmediate` onto `queueMicrotask`
 * (`Libraries/Core/setUpTimers.js`), so on the phone no yield hands the JS
 * thread back to the event loop: a slice-and-yield loop holds the thread for
 * its whole length, and ready fibers chain into one long task. A macrotask
 * on every yield would cost a timer hop each round instead, so a yield here
 * stays a microtask while the stretch it runs in is young, and hops to a
 * timer once the stretch has run `BUDGET_MS`.
 *
 * A stretch is the Effect work the thread has run since it last came back
 * from the event loop, which no JavaScript can see directly, so it is
 * reckoned from what this scheduler can see:
 * - Work asked for from inside a task this scheduler ran belongs to that
 *   task's stretch, however long the task has run.
 * - A hop's timer is a task of its own on the event loop, so its stretch
 *   starts as it runs.
 * - Work asked for from outside, by a fiber resumed from a promise or a
 *   native callback or started by `runFork`, starts a stretch where it comes
 *   a gap (`GAP_MS`) after this scheduler's last task ended, the thread
 *   having been idle or on other work between, and continues the last
 *   stretch where it comes sooner, as a promise handed from one fiber to
 *   another within one task does.
 */

import { Scheduler } from "effect";

/** How long the thread may run Effect work before a yield hands it back to the event loop: half a frame at 60 Hz, one at 120 Hz. */
const BUDGET_MS = 8;

/** How long after this scheduler's last task a request from outside it is taken to start a stretch of its own. */
const GAP_MS = 1;

/** What a budgeted scheduler reads the time on and hands its tasks to. */
export interface BudgetedSchedulerSeams {
  /** A monotonic time in milliseconds. */
  readonly now: () => number;
  /** Runs `task` once the running JavaScript returns, before the event loop takes another turn. */
  readonly microtask: (task: () => void) => void;
  /** Runs `task` on a later turn of the event loop; the stop handed back cancels it. */
  readonly macrotask: (task: () => void) => () => void;
}

/** The platform's own clock, microtask, and `setTimeout(0)`. */
const PLATFORM_SEAMS: BudgetedSchedulerSeams = {
  now: () => performance.now(),
  microtask: (task) => queueMicrotask(task),
  macrotask: (task) => {
    const timer = setTimeout(task, 0);

    return () => clearTimeout(timer);
  },
};

/**
 * Effect's `MixedScheduler`, its op budget and its dispatch by priority
 * kept, over a dispatch that stays a microtask while the stretch is under
 * `BUDGET_MS` and hops to a macrotask past it (the module's comment says how
 * a stretch is reckoned). Every dispatcher it makes shares the one stretch,
 * since the thread they all run on is one.
 */
export function budgetedScheduler(
  seams: BudgetedSchedulerSeams = PLATFORM_SEAMS,
): Scheduler.Scheduler {
  let stretchStartedAt = Number.NEGATIVE_INFINITY;
  let lastRanAt = Number.NEGATIVE_INFINITY;
  /** How many of this scheduler's tasks stand on the stack now. */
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
