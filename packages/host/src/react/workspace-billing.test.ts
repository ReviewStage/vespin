import type { BillingStatusAnswer } from "@repo/features/billing-wire";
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
  workspaceBillingQuery,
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

const BILLING: BillingStatusAnswer = {
  live: true,
  setUp: true,
  blocked: false,
  usage: [],
  includedMicroUsd: 20_000_000,
  owedMicroUsd: 0,
};

it("follows one workspace's billing, tries a failed read again, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.WORKSPACE_BILLING_FOLLOW]: followed,
    [ACT_KIND.WORKSPACE_BILLING_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<unknown> | undefined;

  function Billing({ workspaceId }: { readonly workspaceId: string | undefined }) {
    read = useLiveRead(workspaceBillingQuery(workspaceId));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries a workspace's billing alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (workspaceId: string | undefined) =>
    createElement(HostDataProvider, props, createElement(Billing, { workspaceId }));

  const write = (billing: AppStateSnapshot[typeof LIVE_READ.WORKSPACE_BILLING]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.WORKSPACE_BILLING]: billing })));

  const page = await act(async () => create(drawn(undefined)));
  expect(followed).not.toHaveBeenCalled();
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn("acme")));
  expect(followed.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await write({ other: { rows: BILLING } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ acme: { failed: true }, other: { rows: BILLING } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await write({ acme: { rows: BILLING } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: BILLING });

  await act(async () => page.update(drawn("other")));
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
  expect(followed).toHaveBeenLastCalledWith({ workspaceId: "other" });
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
