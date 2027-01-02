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
import { HELD_STANDING, type HeldRead } from "../held-read.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import { agentWorkspaceToolsQuery, HostDataProvider, type HostFollow, useHeld } from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const snapshot = (moved: Partial<AppStateSnapshot> = {}): AppStateSnapshot => ({
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
  ...moved,
});

it("follows an agent's tools once it is named, reads no other agent's, and lets go", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const opened = vi.fn(() => new Promise<never>(() => undefined));
  const stopped = vi.fn<() => void>();
  const draws: HeldRead<unknown>[] = [];

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.AGENTS_WORKSPACE_TOOLS_FOLLOW]: opened,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  function Reader({ agentId }: { readonly agentId: string | undefined }) {
    draws.push(useHeld(agentWorkspaceToolsQuery(agentId)));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this query opens the act named above alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const reading = (agentId: string | undefined) =>
    createElement(HostDataProvider, props, createElement(Reader, { agentId }));

  const page = await act(async () => create(reading(undefined)));

  const write = (moved: Partial<AppStateSnapshot>) =>
    act(async () => appState.write(snapshot(moved)));

  expect(opened).not.toHaveBeenCalled();

  await act(async () => page.update(reading("scout")));
  expect(opened.mock.calls).toEqual([[{ agentId: "scout" }]]);

  const rows = { machines: [] };
  await write({ [LIVE_READ.WORKSPACE_TOOLS]: { other: { rows } } });
  expect(draws.at(-1)).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ [LIVE_READ.WORKSPACE_TOOLS]: { scout: { rows } } });
  expect(draws.at(-1)).toEqual({ standing: HELD_STANDING.LIVE, value: rows });

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledOnce();
});
