import { LIVE_READ } from "@repo/features/live-wire";
import { PROVIDER_KEY_PROVIDER, PROVIDER_KEY_STATUS } from "@repo/features/provider-key-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import type { AppProviderKeyList, AppStateSnapshot } from "../app-state.js";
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
  providerKeysQuery,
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

const keysEnding = (hint: string): AppProviderKeyList => ({
  keys: [
    {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      hint,
      addedAt: 0,
      status: PROVIDER_KEY_STATUS.VERIFIED,
      statusAt: 0,
    },
  ],
});

const ACME: AppProviderKeyList = {
  ...keysEnding("1111"),
  workspaceKeys: keysEnding("2222").keys,
};

const OTHER = keysEnding("3333");

const RAJ = keysEnding("4444");

it("follows one account's keys in one workspace, tries a failed read again, opens nothing for a reader that rests, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.PROVIDER_KEYS_FOLLOW]: followed,
    [ACT_KIND.PROVIDER_KEYS_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<AppProviderKeyList> | undefined;

  interface Reads {
    readonly accountId?: string;
    readonly workspaceId?: string;
    readonly rests?: true;
  }

  function Keys({ accountId, workspaceId, rests }: Reads) {
    read = useLiveRead(providerKeysQuery(accountId, workspaceId, rests && { rests }));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries an account's keys alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (reads: Reads) =>
    createElement(HostDataProvider, props, createElement(Keys, reads));

  const write = (keys: AppStateSnapshot[typeof LIVE_READ.PROVIDER_KEYS]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.PROVIDER_KEYS]: keys })));

  const page = await act(async () => create(drawn({})));
  await write({
    dana: { acme: { rows: ACME }, other: { rows: OTHER } },
    raj: { acme: { rows: RAJ } },
  });

  for (const missing of [{}, { accountId: "dana" }, { workspaceId: "acme" }]) {
    await act(async () => page.update(drawn(missing)));
    expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
    await act(async () => read?.retry());
  }

  expect(followed).not.toHaveBeenCalled();
  expect(retried).not.toHaveBeenCalled();

  await act(async () =>
    page.update(drawn({ accountId: "dana", workspaceId: "acme", rests: true })),
  );
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ACME });
  await act(async () => read?.retry());
  expect(retried).toHaveBeenCalledOnce();
  expect(followed).not.toHaveBeenCalled();

  await act(async () => page.update(drawn({ accountId: "dana", workspaceId: "acme" })));
  expect(followed.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await write({ dana: { other: { rows: OTHER } }, raj: { acme: { rows: RAJ } } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({
    dana: { acme: { failed: true }, other: { rows: OTHER } },
    raj: { acme: { rows: RAJ } },
  });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[{ workspaceId: "acme" }], [{ workspaceId: "acme" }]]);
  expect(stopped).not.toHaveBeenCalled();

  await act(async () => page.update(drawn({ accountId: "dana", workspaceId: "other" })));
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: OTHER });
  expect(followed.mock.calls).toEqual([[{ workspaceId: "acme" }], [{ workspaceId: "other" }]]);
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.update(drawn({ accountId: "raj", workspaceId: "acme" })));
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: RAJ });

  await act(async () => page.unmount());
  expect(followed).toHaveBeenCalledTimes(3);
  expect(stopped).toHaveBeenCalledTimes(3);
});
