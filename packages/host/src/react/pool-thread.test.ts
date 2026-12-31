import { LIVE_READ } from "@repo/features/live-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import type { AppStateSnapshot } from "../app-state.js";
import { appStateStore } from "../app-state-slices.js";
import { initialAppState } from "../client/app-state-store.js";
import type { ActPortClient } from "../contract/index.js";
import { HELD_STANDING } from "../held-read.js";
import type { KeptNowRead } from "../kept-now.js";
import type { PoolRow } from "../pool-rows.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import {
  HostDataProvider,
  type HostFollow,
  type LiveReadHeld,
  poolThreadQuery,
  useKeptFirst,
  useLiveRead,
} from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const snapshot = (moved: Partial<AppStateSnapshot> = {}): AppStateSnapshot => ({
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
  ...moved,
});

type Threads = AppStateSnapshot[typeof LIVE_READ.POOL_THREAD];

type Thread = readonly [agentId: string | undefined, root: string | undefined];

function stage(keptNow?: KeptNowRead) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.POOL_THREAD_FOLLOW]: followed,
    [ACT_KIND.POOL_THREAD_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  const props = {
    client: new QueryClient(),
    // SAFETY: these readers open and retry a thread alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
    keptNow,
  };

  const write = (threads: Threads) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.POOL_THREAD]: threads })));

  return { props, write, followed, retried, stopped };
}

it("follows one thread, tries a failed read again, lets go, and never reads another's", async () => {
  const { props, write, followed, retried, stopped } = stage();
  const replies: readonly PoolRow[] = [];
  let read: LiveReadHeld<readonly PoolRow[]> | undefined;

  function Reader({ thread: [agentId, root] }: { readonly thread: Thread }) {
    read = useLiveRead(poolThreadQuery(agentId, root));

    return null;
  }

  const drawn = (...thread: Thread) =>
    createElement(HostDataProvider, props, createElement(Reader, { thread }));

  const page = await act(async () => create(drawn(undefined, undefined)));
  await write({ ada: { plan: { rows: replies } } });

  for (const [agentId, root] of [
    ["ada", undefined],
    [undefined, "plan"],
    ["ada", ""],
    ["", "plan"],
  ] as const) {
    await act(async () => page.update(drawn(agentId, root)));
    await act(async () => read?.retry());
    expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
  }

  expect(followed).not.toHaveBeenCalled();
  expect(retried).not.toHaveBeenCalled();

  await act(async () => page.update(drawn("ada", "plan")));
  await act(async () => page.update(drawn("ada", "plan")));
  expect(followed.mock.calls).toEqual([[{ agentId: "ada", root: "plan" }]]);
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: replies });

  await act(async () => page.update(drawn("ada", "build")));
  expect(followed).toHaveBeenLastCalledWith({ agentId: "ada", root: "build" });
  expect(stopped).toHaveBeenCalledOnce();
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ ada: { plan: { rows: replies }, build: { failed: true } } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[{ agentId: "ada", root: "build" }]]);

  await act(async () => page.update(drawn("grace", "plan")));
  expect(followed).toHaveBeenLastCalledWith({ agentId: "grace", root: "plan" });
  expect(stopped).toHaveBeenCalledTimes(2);
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.unmount());
  expect(followed).toHaveBeenCalledTimes(3);
  expect(stopped).toHaveBeenCalledTimes(3);
});

it("draws what a select makes of the kept thread until the live one lands, and opens no follow", async () => {
  const keptNow = vi.fn<KeptNowRead>((state) => ({
    ...state,
    [LIVE_READ.POOL_THREAD]: { ada: { plan: { rows: [], kept: true } } },
  }));

  const { props, write, followed } = stage(keptNow);
  const draws: (string | undefined)[] = [];

  const selectStanding =
    (root: string) =>
    (state: AppStateSnapshot): string | undefined => {
      const held = state[LIVE_READ.POOL_THREAD].ada?.[root];

      return held && (held.kept === true ? "kept" : "live");
    };

  const selects = { plan: selectStanding("plan"), build: selectStanding("build") };

  function Reader({ root }: { readonly root: keyof typeof selects }) {
    draws.push(useKeptFirst(poolThreadQuery("ada", root), selects[root]));

    return null;
  }

  const drawn = (root: keyof typeof selects) =>
    createElement(HostDataProvider, props, createElement(Reader, { root }));

  const page = await act(async () => create(drawn("plan")));
  await act(async () => page.update(drawn("plan")));
  expect(new Set(draws)).toEqual(new Set(["kept"]));
  expect(keptNow).toHaveBeenCalledOnce();

  await write({ ada: { plan: { rows: [] } } });
  expect(draws.at(-1)).toBe("live");

  await write({});
  expect(draws.at(-1)).toBeUndefined();

  await act(async () => page.update(drawn("build")));
  expect(draws.at(-1)).toBeUndefined();
  expect(keptNow).toHaveBeenCalledTimes(2);
  expect(followed).not.toHaveBeenCalled();

  await act(async () => page.unmount());
});
