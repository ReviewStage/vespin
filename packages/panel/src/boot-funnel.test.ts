// @vitest-environment jsdom

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { productEventFromWire } from "@repo/features/analytics";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AppPlatform } from "./app-platform.js";
import { BOOT_STAGE, installBootFunnel, noteBootStage } from "./boot-funnel.js";
import { handState, stateWith, type WrittenTasksView } from "./testing/app-state.js";
import { drawAppWindow, layAppState, letAppWindowGo } from "./testing/app-window.js";
import { advanceFakeTimers, testQueryClientNow } from "./testing/copy-feedback.js";

interface Counted {
  readonly name: string;
  readonly properties: object;
}

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const READ = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  listAnswered: true,
  listed: true,
  workspacesStatus: TASKS_READ.READY,
  workspaces: [ACME],
  coldReads: { count: 4, drawMs: 600 },
  tasks: [],
  taskAgents: [],
} satisfies WrittenTasksView;

const { listAnswered: _answered, ...KEPT } = READ;

const UNREAD: WrittenTasksView = {
  ...KEPT,
  listStatus: TASKS_READ.READING,
  listed: false,
};

const SIGNED_OUT = { status: ACCOUNT_STATUS.SIGNED_OUT } as const;

const SIGNED_IN = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  email: "dev@example.com",
  name: "Dev",
  provider: "github",
} as const;

let now = 0;

let visibility: DocumentVisibilityState = "visible";

let counted: Counted[] = [];

let uninstall: () => void = () => undefined;

let longTasks: PerformanceEntry[] = [];

let watching = 0;

class LongTasks {
  static readonly supportedEntryTypes = ["longtask"];
  observe(): void {
    watching += 1;
  }
  disconnect(): void {
    watching -= 1;
  }
  takeRecords(): PerformanceEntry[] {
    return longTasks;
  }
}

function longTask(startTime: number, duration: number): PerformanceEntry {
  return { name: "self", entryType: "longtask", startTime, duration, toJSON: () => ({}) };
}

function show(next: DocumentVisibilityState): void {
  visibility = next;
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
}

async function pass(ms: number): Promise<void> {
  now += ms;
  await advanceFakeTimers(ms);
}

async function boot(tasks: WrittenTasksView, signedOut = false): Promise<void> {
  const { run } = stateWith({}, {});
  handState(
    {},
    signedOut ? { tasks, account: SIGNED_OUT, run: { ...run, accountRequired: true } } : { tasks },
  );
  uninstall = installBootFunnel({ client: testQueryClientNow(), evaluatedAt: 300 });
  noteBootStage(BOOT_STAGE.STARTED);
  now = 700;
  noteBootStage(BOOT_STAGE.STANDING);
  now = 1100;
  await drawAppWindow(platform);
  await pass(0);
}

function eventsNamed(name: string): readonly object[] {
  return counted.filter((each) => each.name === name).map((each) => each.properties);
}

const platform: Pick<AppPlatform, "recordSurfaceEvent"> = {
  recordSurfaceEvent: (name, properties) => {
    const sent = productEventFromWire({ name, at: 1, properties: { ...properties } });
    expect(sent?.properties).toEqual(properties);
    counted.push({ name, properties });
  },
};

beforeEach(() => {
  now = 400;
  visibility = "visible";
  counted = [];
  longTasks = [];
  watching = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: false });
  vi.stubGlobal("PerformanceObserver", LongTasks);
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(now));

    return 0;
  });
});

afterEach(() => {
  uninstall();
  letAppWindowGo();
  testQueryClientNow().clear();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("a boot in front counts one ready launch, with each stage as a rung since navigation and whether its rows were kept", async () => {
  await boot(READ);

  expect(eventsNamed("app:ready")).toEqual([
    {
      launch_seconds: 1,
      evaluated_seconds: 0.2,
      started_seconds: 0.4,
      standing_seconds: 0.6,
      committed_seconds: 1,
      rows_drawn_seconds: 1,
      deliveries: expect.any(Number),
      ready_after: "launch",
      first_rows: "feed",
      landing: expect.any(String),
    },
  ]);

  await pass(20_000);
  expect(eventsNamed("app:ready")).toHaveLength(1);
  expect(eventsNamed("app:not_ready")).toEqual([]);

  uninstall();
  letAppWindowGo();
  counted = [];
  await boot(KEPT);
  expect(eventsNamed("app:ready")).toMatchObject([{ first_rows: "kept" }]);
});

test("a boot whose tasks stay unread for ten seconds in front counts not ready once, then ready when they land", async () => {
  await boot(UNREAD);
  await pass(8000);
  show("hidden");
  await pass(60_000);
  expect(eventsNamed("app:not_ready")).toEqual([]);

  show("visible");
  await pass(3000);
  expect(eventsNamed("app:not_ready")).toEqual([
    {
      evaluated_seconds: 0.2,
      started_seconds: 0.4,
      standing_seconds: 0.6,
      committed_seconds: 1,
      deliveries: expect.any(Number),
      ready_after: "front",
      inbox_read: "out",
      tasks_read: "out",
      workspaces_read: "answered",
      landing: expect.any(String),
    },
  ]);

  await layAppState(() => ({ tasks: READ }));
  await pass(0);
  expect(eventsNamed("app:ready")).toMatchObject([{ launch_seconds: 3, ready_after: "front" }]);
});

test("a window that waited at sign-in counts nothing until the sign-in, then ready from it", async () => {
  await boot(READ, true);
  await pass(30_000);
  expect(eventsNamed("app:not_ready")).toEqual([]);
  expect(eventsNamed("app:ready")).toEqual([]);

  await layAppState(() => ({ account: SIGNED_IN, tasks: UNREAD }));
  await pass(1500);
  await layAppState(() => ({ tasks: READ }));
  await pass(0);
  expect(eventsNamed("app:ready")).toEqual([
    {
      launch_seconds: 1.5,
      ready_after: "sign_in",
      first_rows: "feed",
      landing: expect.any(String),
    },
  ]);
  await pass(30_000);
  expect(eventsNamed("app:not_ready")).toEqual([]);
});

test("the launch's first three minutes count their long tasks and cold reads, once", async () => {
  await boot(READ);
  longTasks = [longTask(500, 300), longTask(900, 900), longTask(200_000, 5000)];
  await pass(180_000);
  await pass(180_000);

  expect(eventsNamed("launch:load")).toEqual([
    {
      long_tasks: 1,
      long_task_ms: 1000,
      cold_reads: 3,
      cold_read_ms: 500,
      load_window: "whole",
    },
  ]);
});

test("leaving during the launch cuts its load short, and the return counts no resume", async () => {
  await boot(READ);
  show("hidden");
  show("visible");
  await pass(60_000);

  expect(eventsNamed("launch:load")).toMatchObject([{ load_window: "cut_short" }]);
  expect(eventsNamed("resume:load")).toEqual([]);
});

test("a return after the launch counts how long the window was away and the minute that follows", async () => {
  await boot(READ);
  await pass(180_000);
  show("hidden");
  await pass(120_000);
  show("visible");
  longTasks = [longTask(now - 10, 4000), longTask(now + 10, 600), longTask(now + 900, 60)];
  await pass(60_000);

  expect(eventsNamed("resume:load")).toEqual([
    {
      long_tasks: expect.any(Number),
      long_task_ms: 500,
      longest_task_ms: 500,
      deliveries: 0,
      away_seconds: 120,
      load_window: "whole",
    },
  ]);

  show("hidden");
  show("visible");
  show("hidden");
  expect(eventsNamed("resume:load")).toHaveLength(2);
  expect(eventsNamed("resume:load")[1]).toMatchObject({
    away_seconds: 0,
    load_window: "cut_short",
  });
});

test("a browser that reports no long tasks counts no load", async () => {
  vi.stubGlobal("PerformanceObserver", undefined);
  await boot(READ);
  await pass(180_000);
  expect(counted.map(({ name }) => name)).not.toContain("launch:load");
  expect(eventsNamed("app:ready")).toHaveLength(1);
});

test("a funnel taken down before its launch's load is counted stops watching long tasks", () => {
  uninstall = installBootFunnel({ client: testQueryClientNow() });
  expect(watching).toBe(1);

  uninstall();
  expect(watching).toBe(0);
});
