import { LIVE_READ } from "@repo/features/live-wire";
import type { HeldTask } from "@repo/features/tasks-view";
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
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import {
  HostDataProvider,
  type HostFollow,
  heldTaskQuery,
  type LiveReadHeld,
  useHeldList,
  useLiveRead,
  useReadAgain,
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

const GONE: HeldTask = { gone: true };

function stage() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.TASKS_HELD_FOLLOW]: followed,
    [ACT_KIND.TASKS_HELD_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  const props = {
    client: new QueryClient(),
    // SAFETY: these readers open and retry a held task alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
    keptNow: (state: AppStateSnapshot): AppStateSnapshot => ({
      ...state,
      [LIVE_READ.HELD_TASK]: { kept: { rows: GONE, kept: true } },
    }),
  };

  const write = (tasks: AppStateSnapshot[typeof LIVE_READ.HELD_TASK]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.HELD_TASK]: tasks })));

  return { props, write, followed, retried, stopped };
}

interface Reads {
  readonly taskId: string | undefined;
}

it("follows one task, tries a failed read again, and never reads another's", async () => {
  const { props, write, followed, retried, stopped } = stage();
  let read: LiveReadHeld<HeldTask> | undefined;

  function Document({ taskId }: Reads) {
    read = useLiveRead(heldTaskQuery(taskId));

    return null;
  }

  const drawn = (reads: Reads) =>
    createElement(HostDataProvider, props, createElement(Document, reads));

  const page = await act(async () => create(drawn({ taskId: undefined })));
  await write({ one: { rows: GONE } });
  await act(async () => read?.retry());
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
  expect(followed).not.toHaveBeenCalled();
  expect(retried).not.toHaveBeenCalled();

  await act(async () => page.update(drawn({ taskId: "one" })));
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: GONE });
  expect(followed.mock.calls).toEqual([[{ taskId: "one" }]]);

  await write({ one: { failed: true }, two: { rows: GONE } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[{ taskId: "one" }]]);

  await write({ one: { rows: GONE } });
  await act(async () => page.update(drawn({ taskId: "two" })));
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
  expect(followed).toHaveBeenLastCalledWith({ taskId: "two" });
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});

it("opens nothing for a list that rests, reads only what the host holds, and still tries again", async () => {
  const { props, write, followed, retried } = stage();
  let held: ReturnType<typeof useHeldList<typeof LIVE_READ.HELD_TASK>> = [];
  let retry: () => Promise<void> = async () => undefined;

  function Standing({ taskId }: Reads) {
    const query = heldTaskQuery(taskId, { rests: true });
    const readAgain = useReadAgain();
    held = useHeldList([query]);
    retry = () => readAgain(query);

    return null;
  }

  const drawn = (reads: Reads) =>
    createElement(HostDataProvider, props, createElement(Standing, reads));

  const page = await act(async () => create(drawn({ taskId: "kept" })));
  expect(held).toEqual([{ standing: HELD_STANDING.NEVER }]);

  await write({ kept: { failed: true }, two: { rows: GONE } });
  expect(held).toEqual([{ standing: HELD_STANDING.NEVER_FAILED }]);
  await act(async () => retry());
  expect(retried.mock.calls).toEqual([[{ taskId: "kept" }]]);

  await act(async () => page.update(drawn({ taskId: "two" })));
  expect(held).toEqual([{ standing: HELD_STANDING.LIVE, value: GONE }]);

  await act(async () => page.update(drawn({ taskId: undefined })));
  expect(held).toEqual([{ standing: HELD_STANDING.NEVER }]);
  expect(followed).not.toHaveBeenCalled();

  await act(async () => page.unmount());
});
