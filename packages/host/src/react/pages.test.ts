import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, type PageLine, type PagePlace } from "@repo/features/page-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import type { AppStateSnapshot } from "../app-state.js";
import { appStateStore } from "../app-state-slices.js";
import { initialAppState } from "../client/app-state-store.js";
import type { ActPortClient } from "../contract/index.js";
import { HELD_STANDING, type HeldRead } from "../held-read.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import { HostDataProvider, type HostFollow, pagesQuery, useHeld } from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const snapshot = (moved: Partial<AppStateSnapshot> = {}): AppStateSnapshot => ({
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
  ...moved,
});

const pagesOf = (id: string): readonly PageLine[] => [
  { id, title: `Page ${id}`, version: 2, at: Date.UTC(2026, 0, 8) },
];

const TASKS = pagesOf("task-page");

const AGENTS = pagesOf("agent-page");

const SHARED_ID = "one-id";

it("follows a task's pages or an agent's, never reads the other's under the same id, and lets go", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const stopped = vi.fn<() => void>();
  const acts: Partial<ActPortClient> = { [ACT_KIND.TASKS_PAGES_FOLLOW]: followed };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let held: HeldRead<readonly PageLine[]> | undefined;

  function Pages({ place }: { readonly place: PagePlace | undefined }) {
    held = useHeld(pagesQuery(place));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens a place's pages alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (place: PagePlace | undefined) =>
    createElement(HostDataProvider, props, createElement(Pages, { place }));

  const write = (pages: AppStateSnapshot[typeof LIVE_READ.PAGES]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.PAGES]: pages })));

  const page = await act(async () => create(drawn(undefined)));

  await write({
    [PAGE_OWNER.TASK]: {},
    [PAGE_OWNER.AGENT]: { [SHARED_ID]: { rows: AGENTS } },
  });
  expect(followed).not.toHaveBeenCalled();
  expect(held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn({ taskId: SHARED_ID })));
  expect(followed.mock.calls).toEqual([[{ taskId: SHARED_ID }]]);
  expect(held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn({ taskId: SHARED_ID })));
  expect(followed).toHaveBeenCalledOnce();
  expect(stopped).not.toHaveBeenCalled();

  await write({
    [PAGE_OWNER.TASK]: { [SHARED_ID]: { rows: TASKS } },
    [PAGE_OWNER.AGENT]: { [SHARED_ID]: { failed: true } },
  });
  expect(held).toEqual({ standing: HELD_STANDING.LIVE, value: TASKS });

  await act(async () => page.update(drawn({ agentId: SHARED_ID })));
  expect(followed).toHaveBeenLastCalledWith({ agentId: SHARED_ID });
  expect(stopped).toHaveBeenCalledOnce();
  expect(held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });

  await write({
    [PAGE_OWNER.TASK]: { [SHARED_ID]: { rows: TASKS } },
    [PAGE_OWNER.AGENT]: { [SHARED_ID]: { rows: AGENTS } },
  });
  expect(held).toEqual({ standing: HELD_STANDING.LIVE, value: AGENTS });

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
