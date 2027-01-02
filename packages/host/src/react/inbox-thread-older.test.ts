import type { InboxThreadOlder } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import type { LiveReadSlices, StagedAppState } from "../app-state.js";
import { appStateStore } from "../app-state-slices.js";
import { initialAppState } from "../client/app-state-store.js";
import type { ActPortClient } from "../contract/index.js";
import { HELD_STANDING, type HeldRead } from "../held-read.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import { HostDataProvider, type HostFollow, inboxThreadOlderQuery, useHeld } from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const snapshot = (moved: Partial<StagedAppState> = {}): StagedAppState => ({
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
  ...moved,
});

const olderFrom = (top: string): InboxThreadOlder => ({ top, messages: [] });

const FIRST = olderFrom("acme-first");

const SECOND = olderFrom("acme-second");

const FIRST_ELSEWHERE = olderFrom("other-first");

it("follows one thread's earlier messages in one workspace, lets go, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.AGENTS_INBOX_THREAD_OLDER_FOLLOW]: followed,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: HeldRead<InboxThreadOlder> | undefined;

  interface Reads {
    readonly workspaceId?: string;
    readonly itemId?: string;
  }

  function Older({ workspaceId, itemId }: Reads) {
    read = useHeld(inboxThreadOlderQuery(workspaceId, itemId));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens a thread's earlier messages alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (reads: Reads) =>
    createElement(HostDataProvider, props, createElement(Older, reads));

  const write = (older: LiveReadSlices[typeof LIVE_READ.INBOX_THREAD_OLDER]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.INBOX_THREAD_OLDER]: older })));

  const page = await act(async () => create(drawn({})));

  await write({
    acme: { second: { rows: SECOND } },
    other: { first: { rows: FIRST_ELSEWHERE } },
  });

  for (const missing of [{}, { workspaceId: "acme" }, { itemId: "first" }]) {
    await act(async () => page.update(drawn(missing)));
    expect(read).toEqual({ standing: HELD_STANDING.NEVER });
  }

  expect(followed).not.toHaveBeenCalled();

  await act(async () => page.update(drawn({ workspaceId: "acme", itemId: "first" })));
  expect(followed.mock.calls).toEqual([[{ workspaceId: "acme", itemId: "first" }]]);
  expect(read).toEqual({ standing: HELD_STANDING.NEVER });

  await write({
    acme: { first: { rows: FIRST }, second: { rows: SECOND } },
    other: { first: { rows: FIRST_ELSEWHERE } },
  });
  expect(read).toEqual({ standing: HELD_STANDING.LIVE, value: FIRST });
  expect(stopped).not.toHaveBeenCalled();

  await act(async () => page.update(drawn({ workspaceId: "acme", itemId: "second" })));
  expect(followed).toHaveBeenLastCalledWith({ workspaceId: "acme", itemId: "second" });
  expect(stopped).toHaveBeenCalledOnce();
  expect(read).toEqual({ standing: HELD_STANDING.LIVE, value: SECOND });

  await act(async () => page.update(drawn({ workspaceId: "other", itemId: "first" })));
  expect(followed).toHaveBeenLastCalledWith({ workspaceId: "other", itemId: "first" });
  expect(stopped).toHaveBeenCalledTimes(2);
  expect(read).toEqual({ standing: HELD_STANDING.LIVE, value: FIRST_ELSEWHERE });

  await act(async () => page.unmount());
  expect(followed).toHaveBeenCalledTimes(3);
  expect(stopped).toHaveBeenCalledTimes(3);
});
