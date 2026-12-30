import { runModeFor } from "@repo/host";
import { appStateStore } from "@repo/host/app-state-slices";
import { initialAppState } from "@repo/host/client";
import type { ActPortClient } from "@repo/host/contract";
import { HostDataProvider, useHostActs, useWindow } from "@repo/host/react";
import { WINDOW_READ } from "@repo/host/read-window";
import { taskListFollowing } from "@repo/host/task-list-following";
import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";

it("shares the app's React, query client, and live queries with the host's hooks", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const client = new QueryClient();
  // SAFETY: the reader compares the port by identity and calls nothing on it.
  const acts = {} as ActPortClient;
  const appState = appStateStore((tell) => tell());

  const run = {
    launch: { profile: "idle", captureMode: false, fixtureMode: false },
    runMode: runModeFor({ capture: false, fixture: false }),
    appVersion: "1.2.3",
    packaged: true,
    platform: "ios",
  } as const;

  appState.write({
    ...initialAppState(run, false, []),
    window: { fullScreen: false },
    version: 1,
  });
  const following = taskListFollowing();
  following.collections.agents.startSyncImmediate();
  following.write(1, { tasks: [], taskAgents: [] });
  const drawn: unknown[] = [];

  function Reader() {
    const window = useWindow((q) => q.from({ agent: following.collections.agents }));
    drawn.push([useQueryClient() === client, useHostActs() === acts, window.status]);

    return null;
  }

  const props = {
    client,
    acts,
    follows: () => () => undefined,
    appState,
    taskList: following.collections,
  };

  const page = await act(async () =>
    create(createElement(HostDataProvider, props, createElement(Reader))),
  );

  expect(drawn.at(-1)).toEqual([true, true, WINDOW_READ.ROWS]);
  await act(async () => page.unmount());
});
