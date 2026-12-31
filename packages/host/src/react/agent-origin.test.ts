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
  agentOriginQuery,
  HostDataProvider,
  type HostFollow,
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

it("follows an agent's origin, tries a failed read again, and follows nothing for no agent", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const opened = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();
  const draws: LiveReadHeld<unknown>[] = [];

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.AGENTS_ORIGIN_FOLLOW]: opened,
    [ACT_KIND.AGENTS_ORIGIN_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  function Reader({ agentId }: { readonly agentId: string | undefined }) {
    draws.push(useLiveRead(agentOriginQuery(agentId)));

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

  const page = await act(async () =>
    create(createElement(HostDataProvider, props, createElement(Reader, { agentId: "agent-1" }))),
  );

  const write = (moved: Partial<AppStateSnapshot>) =>
    act(async () => appState.write(snapshot(moved)));

  expect(opened.mock.calls).toEqual([[{ agentId: "agent-1" }]]);
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ [LIVE_READ.AGENT_ORIGINS]: { "agent-1": { failed: true } } });
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => draws.at(-1)?.retry());
  expect(retried.mock.calls).toEqual([[{ agentId: "agent-1" }]]);

  await write({ [LIVE_READ.AGENT_ORIGINS]: { "agent-1": { rows: null } } });
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.LIVE, value: null });

  await act(async () =>
    page.update(
      createElement(HostDataProvider, props, createElement(Reader, { agentId: undefined })),
    ),
  );
  expect(stopped).toHaveBeenCalledOnce();
  expect(opened).toHaveBeenCalledOnce();
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.unmount());
});
