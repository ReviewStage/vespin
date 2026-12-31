import { integrationStatusesOfLive } from "@repo/features/integration-live";
import { INTEGRATION_STATUS } from "@repo/features/integration-wire";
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
  integrationsQuery,
  type LiveReadHeld,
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

const ACME = integrationStatusesOfLive([], [], [], { status: INTEGRATION_STATUS.CONNECTED });

const OTHER = integrationStatusesOfLive([], [], [], { status: INTEGRATION_STATUS.EXPIRED });

it("follows one workspace's integrations, tries a failed read again, opens nothing for a reader that rests, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.INTEGRATIONS_FOLLOW]: followed,
    [ACT_KIND.INTEGRATIONS_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<unknown> | undefined;

  interface Reads {
    readonly workspaceId: string | undefined;
    readonly rests?: true;
  }

  function Integrations({ workspaceId, rests }: Reads) {
    read = useLiveRead(integrationsQuery(workspaceId, rests && { rests }));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries a workspace's integrations alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (reads: Reads) =>
    createElement(HostDataProvider, props, createElement(Integrations, reads));

  const write = (integrations: AppStateSnapshot[typeof LIVE_READ.INTEGRATIONS]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.INTEGRATIONS]: integrations })));

  const page = await act(async () => create(drawn({ workspaceId: undefined })));
  expect(followed).not.toHaveBeenCalled();
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn({ workspaceId: "acme", rests: true })));
  await write({ acme: { rows: ACME }, other: { rows: OTHER } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ACME });
  expect(followed).not.toHaveBeenCalled();

  await act(async () => page.update(drawn({ workspaceId: "acme" })));
  expect(followed.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await write({ other: { rows: OTHER } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ acme: { failed: true }, other: { rows: OTHER } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await write({ acme: { rows: ACME } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ACME });

  await act(async () => page.update(drawn({ workspaceId: "other" })));
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
  expect(followed).toHaveBeenLastCalledWith({ workspaceId: "other" });
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
