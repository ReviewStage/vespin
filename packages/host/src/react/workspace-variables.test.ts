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
  useLiveRead,
  workspaceVariablesQuery,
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

it("follows a workspace's variables, says a failed read, tries it again, and lets go", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.WORKSPACE_ENVIRONMENT_FOLLOW]: followed,
    [ACT_KIND.WORKSPACE_ENVIRONMENT_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<unknown> | undefined;

  function Variables() {
    read = useLiveRead(workspaceVariablesQuery("acme"));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries a workspace's variables alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const page = await act(async () =>
    create(createElement(HostDataProvider, props, createElement(Variables))),
  );

  const key = { workspaceId: "acme" };
  expect(followed.mock.calls).toEqual([[key]]);
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () =>
    appState.write(snapshot({ [LIVE_READ.WORKSPACE_ENVIRONMENT]: { acme: { failed: true } } })),
  );
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[key]]);

  await act(async () =>
    appState.write(
      snapshot({
        [LIVE_READ.WORKSPACE_ENVIRONMENT]: { acme: { rows: [] }, other: { failed: true } },
      }),
    ),
  );
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: [] });

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledOnce();
});
