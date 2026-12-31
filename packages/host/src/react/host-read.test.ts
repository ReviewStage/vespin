import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { act, createElement, type ReactElement } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppHostRead } from "../app-state.js";
import { initialAppState } from "../client/app-state-store.js";
import { HELD_STANDING } from "../held-read.js";
import type { HostReadTransport, ShellState } from "../read-transport.js";
import { windowRows } from "../read-window.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import {
  HostReadProvider,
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

function standing() {
  const retries: PromiseWithResolvers<void>[] = [];
  const shell = source<ShellState>(initialAppState(TEST_RUN, false, []));
  const later = source<AppHostRead<never[]> | undefined>(undefined);
  const asked = vi.fn<(...call: Parameters<HostReadTransport["liveRead"]>) => void>();
  const following = taskListFollowing();

  const transport: HostReadTransport = {
    // SAFETY: these screens ask for the Later list alone, whose rows `later` holds.
    liveRead: ((...call: Parameters<HostReadTransport["liveRead"]>) => {
      asked(...call);

      const retry = () => {
        const asking = Promise.withResolvers<void>();
        retries.push(asking);

        return asking.promise;
      };

      return { ...later, retry };
    }) as HostReadTransport["liveRead"],
    taskList: following.collections,
    // SAFETY: no screen here reads the Inbox's rows.
    inboxRows: {} as HostReadTransport["inboxRows"],
    shell,
  };

  return {
    asked,
    following,
    later,
    retries,
    shell,
    within: (child: ReactElement) => createElement(HostReadProvider, { transport }, child),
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
