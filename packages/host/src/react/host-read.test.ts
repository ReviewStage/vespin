import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import type { HeldTask } from "@repo/features/tasks-view";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement, type ReactElement } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, assert, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type { AppHostRead, AppStateSnapshot } from "../app-state.js";
import { appStateStore } from "../app-state-slices.js";
import { initialAppState } from "../client/app-state-store.js";
import type { ActPortClient } from "../contract/index.js";
import { HELD_STANDING, type HeldRead } from "../held-read.js";
import type { KeptNowRead } from "../kept-now.js";
import type { HostReadTransport, ShellState } from "../read-transport.js";
import { windowRows } from "../read-window.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import {
  HostDataProvider,
  HostReadProvider,
  heldTaskQuery,
  laterQuery,
  useGroupRows,
  useRead,
  useRow,
  useRowsOf,
  useShellState,
  useTransportLiveRead,
} from "./index.js";

let page: ReactTestRenderer | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  act(() => page?.unmount());
  page = undefined;
});

function draw(tree: ReactElement): void {
  act(() => {
    if (page === undefined) page = create(tree);
    else page.update(tree);
  });
}

function source<Value>(first: Value) {
  let value = first;
  const listeners = new Set<() => void>();

  return {
    listeners,
    write: (next: Value) => {
      value = next;

      for (const heard of listeners) heard();
    },
    snapshot: () => value,
    subscribe: (heard: () => void) => {
      listeners.add(heard);

      return () => void listeners.delete(heard);
    },
  };
}

const EMPTY: AppStateSnapshot = {
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
};

function signedIn(id: string): AppStateSnapshot["account"] {
  return { status: ACCOUNT_STATUS.SIGNED_IN, id, email: `${id}@example.com`, provider: "github" };
}

const UNUSED_QUERIES_STAY = 1000;

function standing(keptNow?: KeptNowRead) {
  const appState = appStateStore((tell) => tell());
  appState.write({ ...EMPTY, account: signedIn("dana") });
  const retries: PromiseWithResolvers<void>[] = [];
  const shell = source<ShellState>(initialAppState(TEST_RUN, false, []));
  const later = source<AppHostRead<never[]> | undefined>(undefined);
  const task = source<AppHostRead<HeldTask> | undefined>(undefined);
  const asked = vi.fn<(...call: Parameters<HostReadTransport["liveRead"]>) => void>();
  const following = taskListFollowing();

  const transport: HostReadTransport = {
    // SAFETY: these screens ask for the Later list or a held task, whose rows `later` and `task` hold.
    liveRead: ((...call: Parameters<HostReadTransport["liveRead"]>) => {
      asked(...call);

      const retry = () => {
        const asking = Promise.withResolvers<void>();
        retries.push(asking);

        return asking.promise;
      };

      return { ...(call[0] === LIVE_READ.HELD_TASK ? task : later), retry };
    }) as HostReadTransport["liveRead"],
    taskList: following.collections,
    // SAFETY: no screen here reads the Inbox's rows.
    inboxRows: {} as HostReadTransport["inboxRows"],
    shell,
  };

  const data = {
    client: new QueryClient({ defaultOptions: { queries: { gcTime: UNUSED_QUERIES_STAY } } }),
    // SAFETY: a transport read opens its own follow, so no screen here acts.
    acts: {} as ActPortClient,
    follows: () => () => undefined,
    appState,
    taskList: following.collections,
    keptNow,
  };

  return {
    appState,
    asked,
    following,
    later,
    retries,
    shell,
    task,
    within: (child: ReactElement) =>
      createElement(HostDataProvider, data, createElement(HostReadProvider, { transport }, child)),
  };
}

it("refuses a read outside the provider", () => {
  const Reader = () => useShellState((shell) => shell.network.online);
  vi.spyOn(console, "error").mockImplementation(() => undefined);

  expect(() => draw(createElement(Reader))).toThrow("outside `HostReadProvider`");
  page = undefined;
});

it("draws the shell's slice again only when that slice moves", () => {
  const host = standing();
  const drawn: boolean[] = [];
  const selectOnline = (shell: ShellState) => shell.network.online;

  function Reader() {
    drawn.push(useShellState(selectOnline));

    return null;
  }

  draw(host.within(createElement(Reader)));
  act(() => host.shell.write({ ...host.shell.snapshot(), syncApplied: [] }));
  expect(drawn).toEqual([true]);

  act(() =>
    host.shell.write({ ...host.shell.snapshot(), network: { online: false, reachable: false } }),
  );
  expect(drawn).toEqual([true, false]);
});

it("follows a live read while drawn, across redraws, and tells its latest retry until it answers", async () => {
  const host = standing();
  let live: ReturnType<typeof useTransportLiveRead<typeof LIVE_READ.LATER>> | undefined;
  let plain: ReturnType<typeof useRead<typeof LIVE_READ.LATER>> | undefined;

  function Reader({ accountId }: { readonly accountId: string | undefined }) {
    live = useTransportLiveRead(laterQuery(accountId));
    plain = useRead(laterQuery(accountId));

    return null;
  }

  draw(host.within(createElement(Reader, { accountId: "dana" })));
  draw(host.within(createElement(Reader, { accountId: "dana" })));
  expect(host.asked).toHaveBeenCalledTimes(2);
  expect(host.asked).toHaveBeenCalledWith(LIVE_READ.LATER, laterQuery("dana").asked);
  expect(live?.held).toEqual({ standing: HELD_STANDING.NEVER });

  act(() => host.later.write({ failed: true }));
  expect(plain).toEqual({ standing: HELD_STANDING.NEVER_FAILED });

  act(() => {
    void live?.retry();
    void live?.retry();
  });
  expect(live?.retrying).toBe(true);
  await act(async () => host.retries[0]?.resolve());
  expect(live?.retrying).toBe(true);
  await act(async () => host.retries[1]?.resolve());
  expect(live?.retrying).toBe(false);

  act(() => host.later.write({ rows: [] }));
  expect(live?.held).toEqual({ standing: HELD_STANDING.LIVE, value: [] });

  draw(host.within(createElement(Reader, { accountId: undefined })));
  expect(host.later.listeners.size).toBe(0);
  expect(live?.held).toEqual({ standing: HELD_STANDING.NEVER });
});

const taskRows = (name: string): HeldTask => ({
  task: {
    id: "task-1",
    workspaceId: "workspace-1",
    name,
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    description: { body: "Send the invites.", assumptions: [] },
  },
});

function taskReader() {
  const plain: HeldRead<HeldTask>[] = [];
  const live: HeldRead<HeldTask>[] = [];

  function Reader({ taskId }: { readonly taskId: string }) {
    plain.push(useRead(heldTaskQuery(taskId)));
    live.push(useTransportLiveRead(heldTaskQuery(taskId)).held);

    return null;
  }

  return { plain, live, read: (taskId: string) => createElement(Reader, { taskId }) };
}

it("draws the rows this device kept on the first frame, until the live read or another account", () => {
  const kept = taskRows("Kept");

  const host = standing((state) =>
    state.account.status === ACCOUNT_STATUS.SIGNED_IN && state.account.id === "dana"
      ? { ...state, [LIVE_READ.HELD_TASK]: { "task-1": { rows: kept, kept: true } } }
      : state,
  );

  const { plain, live, read } = taskReader();
  const keptRead = { standing: HELD_STANDING.KEPT, value: kept };
  draw(host.within(read("task-1")));
  expect([plain[0], live[0]]).toEqual([keptRead, keptRead]);

  draw(host.within(read("task-2")));
  expect(plain.at(-1)).toEqual({ standing: HELD_STANDING.NEVER });

  draw(host.within(read("task-1")));
  expect(plain.at(-1)).toEqual(keptRead);
  act(() => host.appState.write({ ...EMPTY, version: 2, account: signedIn("sam") }));
  expect([plain.at(-1), live.at(-1)]).toEqual(Array(2).fill({ standing: HELD_STANDING.NEVER }));

  act(() => host.appState.write({ ...EMPTY, version: 3, account: signedIn("dana") }));
  expect(plain.at(-1)).toEqual(keptRead);
  act(() => host.task.write({ rows: taskRows("Live") }));
  const liveRead = { standing: HELD_STANDING.LIVE, value: taskRows("Live") };
  expect([plain.at(-1), live.at(-1)]).toEqual([liveRead, liveRead]);

  act(() => host.task.write(undefined));
  expect(plain.at(-1)).toEqual({ standing: HELD_STANDING.NEVER });
});

it("hands back the task rows it drew before, once the read is reset and laid anew unchanged", () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const host = standing();
  const { plain, live, read } = taskReader();
  host.task.write({ rows: taskRows("Invite links") });
  draw(host.within(read("task-1")));
  const first = plain.at(-1);
  assert(first !== undefined && "value" in first);

  act(() => host.task.write(undefined));
  expect(plain.at(-1)).toEqual({ standing: HELD_STANDING.NEVER });
  act(() => vi.advanceTimersByTime(2 * UNUSED_QUERIES_STAY));
  act(() => host.task.write({ rows: taskRows("Invite links") }));

  for (const again of [plain.at(-1), live.at(-1)]) {
    assert(again !== undefined && "value" in again);
    expect(again.value).toBe(first.value);
  }
});

it("draws the task list's rows by key, by keys, and by group", () => {
  const host = standing();

  const task = (id: string, parentTaskId: string) =>
    // SAFETY: these readers draw a task's id and its parent alone.
    ({ id, parentTaskId }) as TaskSummary;

  const parentOf = (row: TaskSummary) => row.parentTaskId;
  const byId = (one: TaskSummary, other: TaskSummary) => one.id.localeCompare(other.id);
  let drawn: readonly unknown[] = [];

  function Reader() {
    const row = useRow("tasks", "b");
    const rows = useRowsOf("tasks", ["c", "gone"]);
    const children = windowRows(useGroupRows("tasks", parentOf, ["parent"], byId));
    drawn = [row?.id, rows.map(({ id }) => id), children.map(({ id }) => id)];

    return null;
  }

  host.following.write(1, { tasks: [task("b", "parent"), task("a", "parent")] });
  draw(host.within(createElement(Reader)));
  expect(drawn).toEqual(["b", [], ["a", "b"]]);

  act(() => host.following.write(2, { tasks: [task("a", "parent"), task("c", "parent")] }));
  expect(drawn).toEqual([undefined, ["c"], ["a", "c"]]);
});
