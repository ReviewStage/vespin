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
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import {
  HostDataProvider,
  type HostFollow,
  type LiveReadHeld,
  sandboxSizeQuery,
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

async function mounted(workspaceId: string | undefined) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const opened = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();
  const draws: LiveReadHeld<unknown>[] = [];

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.WORKSPACE_SANDBOX_SIZE_FOLLOW]: opened,
    [ACT_KIND.WORKSPACE_SANDBOX_SIZE_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  function Reader() {
    draws.push(useLiveRead(sandboxSizeQuery(workspaceId)));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this query opens and retries the acts named above alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const page = await act(async () =>
    create(createElement(HostDataProvider, props, createElement(Reader))),
  );

  const write = (moved: Partial<AppStateSnapshot>) =>
    act(async () => appState.write(snapshot(moved)));

  return {
    opened,
    retried,
    stopped,
    write,
    now: () => draws.at(-1),
    unmount: () => page.unmount(),
  };
}

it("follows a workspace's sandbox size, tries a failed read again, and lets go", async () => {
  const page = await mounted("acme");

  expect(page.opened.mock.calls).toEqual([[{ workspaceId: "acme" }]]);
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await page.write({ [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: { acme: { failed: true } } });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => page.now()?.retry());
  expect(page.retried.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  const rows = { vcpus: 4 };
  await page.write({ [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: { acme: { rows } } });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.LIVE, value: rows });

  await act(async () => page.unmount());
  expect(page.stopped).toHaveBeenCalledOnce();
});

it("opens and retries nothing until a workspace is named", async () => {
  const page = await mounted(undefined);

  await page.write({ [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: { acme: { failed: true } } });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.NEVER });
  await act(async () => page.now()?.retry());
  expect(page.opened).not.toHaveBeenCalled();
  expect(page.retried).not.toHaveBeenCalled();
});

it("never reads another workspace's sandbox size", async () => {
  const page = await mounted("acme");

  await page.write({
    [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: { other: { rows: { vcpus: 8 } } },
  });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await page.write({
    [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: {
      acme: { rows: { vcpus: 4 } },
      other: { rows: { vcpus: 8 } },
    },
  });
  expect(page.now()?.held).toEqual({ standing: HELD_STANDING.LIVE, value: { vcpus: 4 } });
  expect(page.opened.mock.calls).toEqual([[{ workspaceId: "acme" }]]);
});
