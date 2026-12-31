import { LIVE_READ } from "@repo/features/live-wire";
import type { MachineAskLine } from "@repo/features/machine-ask-live";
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
  machineAsksQuery,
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

const ask: MachineAskLine = {
  id: "ask",
  deviceId: "mac",
  subject: { command: "pnpm test" },
  askedAt: 1,
  expiresAt: 2,
  lapsed: false,
};

it("follows and retries the account's machine asks, and nothing while signed out", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());

  const asks = {
    ada: { rows: [ask] },
    grace: { rows: [{ ...ask, id: "other" }] },
    alan: { failed: true },
  } as const;

  appState.write(snapshot({ [LIVE_READ.MACHINE_ASKS]: asks }));
  const opened = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();
  const draws: LiveReadHeld<readonly MachineAskLine[]>[] = [];

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.MACHINE_ASKS_FOLLOW]: opened,
    [ACT_KIND.MACHINE_ASKS_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  function Reader({ accountId }: { readonly accountId: string | undefined }) {
    draws.push(useLiveRead(machineAsksQuery(accountId)));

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

  const drawn = (accountId: string | undefined) =>
    createElement(HostDataProvider, props, createElement(Reader, { accountId }));

  const page = await act(async () => create(drawn(undefined)));
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER });
  await act(async () => draws.at(-1)?.retry());
  expect(opened).not.toHaveBeenCalled();
  expect(retried).not.toHaveBeenCalled();

  await act(async () => page.update(drawn("ada")));
  expect(opened.mock.calls).toEqual([[undefined]]);
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.LIVE, value: [ask] });
  await act(async () => draws.at(-1)?.retry());
  expect(retried.mock.calls).toEqual([[undefined]]);

  await act(async () => page.update(drawn("alan")));
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.update(drawn(undefined)));
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER });
  expect(opened).toHaveBeenCalledTimes(2);
  expect(stopped).toHaveBeenCalledTimes(2);

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
