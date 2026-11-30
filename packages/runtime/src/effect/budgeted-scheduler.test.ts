import assert from "node:assert/strict";
import { it } from "vitest";
import { budgetedScheduler } from "./budgeted-scheduler.js";

const QUEUE = { MICROTASK: "microtask", TIMER: "timer" } as const;

type Queue = (typeof QUEUE)[keyof typeof QUEUE];

it("a yield stays a microtask while its stretch is under the budget, waits for a timer past it, and starts a fresh budget on the timer and after a gap", () => {
  let now = 0;
  const microtasks: Array<() => void> = [];
  const timers: Array<() => void> = [];

  const scheduler = budgetedScheduler({
    now: () => now,
    microtask: (task) => void microtasks.push(task),
    macrotask: (task) => {
      timers.push(task);

      return () => {};
    },
  });

  const asked: Array<Queue> = [];

  // Asks for `work` as a fiber's dispatcher does, each on its own, noting where the scheduler put it.
  const ask = (work: () => void = () => {}): void => {
    const microtasksBefore = microtasks.length;
    scheduler.makeDispatcher().scheduleTask(work, 0);
    asked.push(microtasks.length > microtasksBefore ? QUEUE.MICROTASK : QUEUE.TIMER);
  };

  const runMicrotasks = (): void => {
    for (let task = microtasks.shift(); task; task = microtasks.shift()) task();
  };

  // An idle thread's first ask starts a stretch; the slice it runs takes 50 ms and asks again from inside.
  ask(() => {
    now += 50;
    ask(() => {
      now += 0.5;
      ask(() => {
        now += 50;
      });
    });
  });
  runMicrotasks();
  assert.deepEqual(asked, [QUEUE.MICROTASK, QUEUE.TIMER]);

  // The timer is a task of its own, so what it asks for half a millisecond in is a microtask again.
  timers.shift()?.();
  assert.deepEqual(asked, [QUEUE.MICROTASK, QUEUE.TIMER, QUEUE.MICROTASK]);

  // That runs another 50 ms. An ask from outside straight after, as a promise handed on does, is the same stretch.
  runMicrotasks();
  ask();
  assert.equal(asked.at(-1), QUEUE.TIMER);

  // A frame later, the thread having been elsewhere, an ask from outside starts a stretch of its own.
  now += 16;
  ask();
  assert.equal(asked.at(-1), QUEUE.MICROTASK);
});
