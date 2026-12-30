import { LIVE_READ } from "@repo/features/live-wire";
import type { MemorySummary } from "@repo/features/memory-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import { type AppStateSnapshot, memoriesHolder, WORKSPACE_OWN_MEMORIES } from "../app-state.js";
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
  memoriesQuery,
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

const NOW = Date.UTC(2026, 0, 8);

const kept = (id: string): readonly MemorySummary[] => [
  {
    id,
    text: `Kept as ${id}.`,
    keptBy: { userId: "user-dana", name: "Dana" },
    forgettable: true,
    createdAt: NOW,
    updatedAt: NOW,
    source: null,
    recalls30d: 0,
    lastRecalledAt: null,
  },
];

const ACME = kept("acme-own");

const MANAGERS = kept("acme-manager");

const OTHER = kept("other-own");

const MANAGER_ID = "manager-1";

it("follows one workspace's memories or one manager's, tries a failed read again, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.MEMORIES_FOLLOW]: followed,
    [ACT_KIND.MEMORIES_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<unknown> | undefined;

  interface Reads {
    readonly workspaceId: string | undefined;
    readonly managerId?: string;
  }

  function Memories({ workspaceId, managerId }: Reads) {
    read = useLiveRead(memoriesQuery(workspaceId, managerId));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries memories alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (reads: Reads) =>
    createElement(HostDataProvider, props, createElement(Memories, reads));

  const write = (memories: AppStateSnapshot[typeof LIVE_READ.MEMORIES]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.MEMORIES]: memories })));

  const own = WORKSPACE_OWN_MEMORIES;
  const manager = memoriesHolder(MANAGER_ID);
  const other = { [own]: { rows: OTHER }, [manager]: { rows: OTHER } };

  const page = await act(async () => create(drawn({ workspaceId: undefined })));
  expect(followed).not.toHaveBeenCalled();
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn({ workspaceId: "acme" })));
  expect(followed.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await write({ acme: { [manager]: { rows: MANAGERS } }, other });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ acme: { [own]: { failed: true }, [manager]: { rows: MANAGERS } }, other });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await write({ acme: { [own]: { rows: ACME }, [manager]: { failed: true } }, other });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ACME });

  await act(async () => page.update(drawn({ workspaceId: "acme", managerId: MANAGER_ID })));
  expect(followed).toHaveBeenLastCalledWith({ workspaceId: "acme", managerId: MANAGER_ID });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried).toHaveBeenLastCalledWith({ workspaceId: "acme", managerId: MANAGER_ID });

  await write({ acme: { [own]: { rows: ACME }, [manager]: { rows: MANAGERS } } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: MANAGERS });

  await act(async () => page.update(drawn({ workspaceId: "other" })));
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
  expect(followed).toHaveBeenLastCalledWith({ workspaceId: "other" });
  expect(stopped).toHaveBeenCalledTimes(2);

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(3);
});
