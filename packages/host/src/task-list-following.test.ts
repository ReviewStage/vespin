import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { createLiveQueryCollection } from "@tanstack/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { taskListDelivery } from "./app-state.js";
import {
  indexWhenSettled,
  type TaskListFollowing,
  taskListFollowing,
} from "./task-list-following.js";

function tasksNamed(count: number, name: string): TaskSummary[] {
  return Array.from({ length: count }, (_, at) => ({
    id: `task-${at}`,
    workspaceId: "workspace",
    name,
    createdAt: 1,
    updatedAt: 1,
    repository: null,
    status: TASK_STATUS.TODO,
  }));
}

function deliverTasks(
  following: TaskListFollowing,
  version: number,
  sent: TaskSummary[],
  next: TaskSummary[],
): void {
  const delivery = taskListDelivery({ tasks: sent }, { tasks: next }, version);

  if (delivery !== undefined) following.deliver(delivery);
}

describe("taskListFollowing with a large delivery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("commits it over several turns, ready and loaded only once every row is in", async () => {
    const following = taskListFollowing();
    const { tasks, standing } = following.collections;

    const live = createLiveQueryCollection({
      query: (q) => q.from({ task: tasks }),
      startSync: true,
    });

    following.write(1, { tasks: tasksNamed(250, "first") });

    expect(tasks.size).toBeGreaterThan(0);
    expect(tasks.size).toBeLessThan(250);
    expect(tasks.isReady()).toBe(false);
    expect(live.isReady()).toBe(false);
    expect(standing.loaded()).toBe(false);

    vi.runAllTimers();

    expect(tasks.size).toBe(250);
    expect(tasks.isReady()).toBe(true);
    expect(live.isReady()).toBe(true);
    expect(live.size).toBe(250);
    expect(standing.loaded()).toBe(true);

    await live.cleanup();
    following.stop();
  });

  it("applies what arrives meanwhile after it, and small deltas at once", () => {
    const following = taskListFollowing();
    const { tasks } = following.collections;
    const first = tasksNamed(250, "first");
    const renamed = tasksNamed(250, "second");
    const kept = renamed.slice(1);

    following.write(1, { tasks: first });
    deliverTasks(following, 2, first, renamed);
    deliverTasks(following, 3, renamed, kept);

    expect(tasks.has("task-249")).toBe(false);

    vi.runAllTimers();

    expect(tasks.size).toBe(249);
    expect(tasks.has("task-0")).toBe(false);
    expect(tasks.get("task-249")?.name).toBe("second");

    const [, again] = tasksNamed(2, "third");
    deliverTasks(following, 4, kept, again ? [again, ...kept.slice(1)] : kept);

    expect(tasks.get("task-1")?.name).toBe("third");

    following.stop();
  });

  it("keeps each turn bounded across queued deliveries", () => {
    const following = taskListFollowing();
    const { tasks } = following.collections;
    const first = tasksNamed(150, "first");
    let changed = 0;

    const heard = tasks.subscribeChanges(
      (changes) => {
        changed += changes.length;
      },
      { includeInitialState: false },
    );

    following.write(1, { tasks: first });
    deliverTasks(following, 2, first, tasksNamed(150, "second"));

    const turns = [changed];

    while (vi.getTimerCount() > 0) {
      const before = changed;
      vi.advanceTimersToNextTimer();
      turns.push(changed - before);
    }

    expect(changed).toBe(300);
    expect(Math.max(...turns)).toBeLessThanOrEqual(100);

    heard.unsubscribe();
    following.stop();
  });

  it("goes on to what is queued after a listener throws", () => {
    const following = taskListFollowing();
    const { tasks, standing } = following.collections;
    const first = tasksNamed(250, "first");

    const heard = standing.listen(() => {
      heard();
      throw new Error("listener failed");
    });

    following.write(1, { tasks: first });
    deliverTasks(following, 2, first, tasksNamed(250, "second"));

    expect(() => vi.runAllTimers()).toThrow("listener failed");

    vi.runAllTimers();

    expect(tasks.get("task-249")?.name).toBe("second");

    following.stop();
  });

  it("is not wedged by a turn dropped at stop", () => {
    const following = taskListFollowing();

    following.write(1, { tasks: tasksNamed(250, "first") });
    following.stop();
    following.write(2, { tasks: [] });
    vi.runAllTimers();

    expect(following.collections.standing.loaded()).toBe(true);
  });

  it("commits no more once stopped", () => {
    const following = taskListFollowing();

    following.write(1, { tasks: tasksNamed(250, "first") });
    following.stop();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("schedules no further turn when stopped from inside a commit", () => {
    const following = taskListFollowing();
    following.collections.tasks.subscribeChanges(() => following.stop(), {
      includeInitialState: false,
    });

    following.write(1, { tasks: tasksNamed(250, "first") });

    expect(vi.getTimerCount()).toBe(0);
  });
});

function seamsAt(answered: boolean) {
  let now = 0;
  let timers: { at: number; fire: () => void }[] = [];
  let idle: (() => void)[] = [];
  const moves = new Set<() => void>();

  return {
    seams: {
      answered: () => answered,
      hearAnswer: () => () => undefined,
      hearMoves: (heard: () => void) => {
        moves.add(heard);

        return () => moves.delete(heard);
      },
      after: (ms: number, then: () => void) => {
        const timer = { at: now + ms, fire: then };
        timers.push(timer);

        return () => {
          timers = timers.filter((each) => each !== timer);
        };
      },
      whenIdle: (then: () => void) => {
        idle.push(then);

        return () => {
          idle = idle.filter((each) => each !== then);
        };
      },
    },
    move: () => {
      for (const heard of [...moves]) heard();
    },
    advance: (ms: number) => {
      now += ms;
      const due = timers.filter((timer) => timer.at <= now);
      timers = timers.filter((timer) => timer.at > now);

      for (const timer of due) timer.fire();
    },
    runIdle: () => {
      const waiting = idle;
      idle = [];

      for (const then of waiting) then();
    },
  };
}

function counted(indexes: number) {
  let built = 0;

  return {
    index: () => {
      built += 1;

      return built < indexes;
    },
    built: () => built,
  };
}

describe("indexWhenSettled", () => {
  it("builds one index per idle slot once the answered list has been quiet", () => {
    const clock = seamsAt(true);
    const indexes = counted(3);
    indexWhenSettled(indexes.index, clock.seams);

    clock.advance(500);
    clock.move();
    clock.advance(900);
    clock.runIdle();
    expect(indexes.built()).toBe(0);

    clock.advance(100);
    clock.runIdle();
    clock.runIdle();
    expect(indexes.built()).toBe(2);
    clock.runIdle();
    clock.runIdle();
    expect(indexes.built()).toBe(3);
  });

  it("builds by the fallback when the list never goes quiet", () => {
    const clock = seamsAt(true);
    const indexes = counted(3);
    indexWhenSettled(indexes.index, clock.seams);

    for (let at = 0; at < 30_000; at += 500) {
      clock.move();
      clock.advance(500);
    }

    for (let slot = 0; slot < 3; slot += 1) clock.runIdle();
    expect(indexes.built()).toBe(3);
  });

  it("builds by the fallback when the list is never answered", () => {
    const clock = seamsAt(false);
    const indexes = counted(3);
    indexWhenSettled(indexes.index, clock.seams);

    clock.advance(29_999);
    clock.runIdle();
    expect(indexes.built()).toBe(0);

    clock.advance(1);

    for (let slot = 0; slot < 3; slot += 1) clock.runIdle();
    expect(indexes.built()).toBe(3);
  });
});
