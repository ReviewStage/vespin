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
  hostsQuery,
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

it("follows an account's own hosts, tries a failed read again, and lets go", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const opened = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();
  const draws: LiveReadHeld<unknown>[] = [];

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.HOSTS_FOLLOW]: opened,
    [ACT_KIND.HOSTS_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  function Reader({ accountId }: { readonly accountId: string | undefined }) {
    draws.push(useLiveRead(hostsQuery(accountId)));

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
  expect(opened).not.toHaveBeenCalled();
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn("ada")));

  const write = (moved: Partial<AppStateSnapshot>) =>
    act(async () => appState.write(snapshot(moved)));

  expect(opened.mock.calls).toEqual([[undefined]]);
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ [LIVE_READ.HOSTS]: { ada: { failed: true } } });
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => draws.at(-1)?.retry());
  expect(retried.mock.calls).toEqual([[undefined]]);

  const rows = { hosts: [], installScriptUrl: "https://vespin.test/install.sh" };
  await write({ [LIVE_READ.HOSTS]: { ada: { rows } } });
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.LIVE, value: rows });

  await act(async () => page.update(drawn("grace")));
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER });
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
