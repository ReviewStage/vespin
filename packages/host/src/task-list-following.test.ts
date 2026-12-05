import assert from "node:assert/strict";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { afterEach, test, vi } from "vitest";
import { type TaskListFrames, taskListFollowing } from "./task-list-following.js";

const NOW = 400 * 24 * 60 * 60 * 1000;

const LONG_AGO = 1;

function task(id: string, rest: Partial<TaskSummary> = {}): TaskSummary {
  return {
    id,
    workspaceId: "workspace",
    name: id,
    createdAt: LONG_AGO,
    updatedAt: LONG_AGO,
    repository: null,
    status: TASK_STATUS.DONE,
    ...rest,
  };
}

function agent(id: string, taskId: string, rest: Partial<ListedAgent> = {}): ListedAgent {
  return {
    id,
    taskId,
    model: "claude-opus-5-5",
    effort: "high",
    title: id,
    createdAt: LONG_AGO,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: "workspace",
    repository: null,
    startedBy: { userId: "user", name: "Reader" },
    archivedAt: LONG_AGO,
    ...rest,
  };
}

function history(count: number): TaskSummary[] {
  return Array.from({ length: count }, (_, at) => task(`history-${String(at)}`));
}

interface FramesByHand extends TaskListFrames {
  readonly runOne: () => void;
  readonly runAll: () => void;
}

function framesByHand(clock: () => number = () => 0): FramesByHand {
  const waiting: (() => void)[] = [];

  return {
    next: (run) => {
      waiting.push(run);
    },
    now: () => NOW,
    clock,
    runOne: () => {
      waiting.shift()?.();
    },
    runAll: () => {
      for (let run = waiting.shift(); run !== undefined; run = waiting.shift()) run();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("the first frame lands every standing tree whole, with its agents, before any history", () => {
  const frames = framesByHand();
  const following = taskListFollowing(frames);
  const { tasks, agents } = following.collections;

  following.write(1, {
    tasks: [
      task("parent", { status: TASK_STATUS.IN_PROGRESS }),
      task("done-child", { parentTaskId: "parent" }),
      task("old"),
      ...history(1300),
    ],
    taskAgents: [agent("on-done-child", "done-child"), agent("on-old", "old")],
  });

  assert.deepEqual(
    {
      tasks: ["parent", "done-child", "old"].filter((id) => tasks.has(id)),
      agents: ["on-done-child", "on-old"].filter((id) => agents.has(id)),
      landing: following.landing() !== undefined,
    },
    { tasks: ["parent", "done-child"], agents: ["on-done-child"], landing: true },
  );

  frames.runAll();
  assert.equal(tasks.size, 1303);
  assert.equal(following.landing(), undefined);
});

test("a slice that overran its frame makes the slices after it fit one", () => {
  const millisPerRow = 0.5;
  const frameMillis = 1000 / 60;
  let landedRows = (): number => 0;
  const frames = framesByHand(() => landedRows() * millisPerRow);
  const following = taskListFollowing(frames);
  const { tasks } = following.collections;

  landedRows = () => tasks.size;

  following.write(1, {
    tasks: [task("open", { status: TASK_STATUS.IN_PROGRESS }), ...history(3000)],
  });

  const slices: number[] = [];

  for (let frame = 0; frame < 3001 && following.landing() !== undefined; frame += 1) {
    const before = tasks.size;
    frames.runOne();
    slices.push(tasks.size - before);
  }

  const overran = slices.slice(1).filter((rows) => rows * millisPerRow > frameMillis);

  assert.deepEqual({ landed: tasks.size, overran }, { landed: 3001, overran: [] });
});

test("a change to a history row that arrives before its slice lands ends as the change", () => {
  const frames = framesByHand();
  const following = taskListFollowing(frames);
  const { tasks } = following.collections;

  following.write(1, {
    tasks: [task("open", { status: TASK_STATUS.IN_PROGRESS }), ...history(1300)],
  });

  following.deliver({
    version: 2,
    moved: [{ key: ["tasks"], rows: [task("history-1299", { name: "renamed" })] }],
  });

  frames.runAll();

  assert.equal(tasks.get("history-1299")?.name, "renamed");
});

test("a hearer of the landing that throws stops neither the slices nor the writes behind them", () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const frames = framesByHand();
  const following = taskListFollowing(frames);

  following.listenToLanding(() => {
    throw new Error("The hearer failed.");
  });

  following.write(1, {
    tasks: [task("open", { status: TASK_STATUS.IN_PROGRESS }), ...history(1300)],
  });

  following.deliver({
    version: 2,
    moved: [{ key: ["tasks"], rows: [task("late", { status: TASK_STATUS.IN_PROGRESS })] }],
  });

  frames.runAll();

  assert.equal(following.collections.tasks.size, 1302);
});
