import { type AgentInboxScope, INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItem } from "@repo/features/inbox-wire";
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
  holderInboxQuery,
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

const PLAN: AgentInboxScope = { kind: INBOX_SCOPE_KIND.TASK, id: "plan" };

const BUILD: AgentInboxScope = { kind: INBOX_SCOPE_KIND.TASK, id: "build" };

it("follows and retries one holder's inbox, lets go, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  const planned: readonly InboxItem[] = [];
  appState.write(
    snapshot({
      [LIVE_READ.HOLDER_INBOX]: { [INBOX_SCOPE_KIND.TASK]: { plan: { rows: planned } } },
    }),
  );
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();
  const draws: LiveReadHeld<readonly InboxItem[]>[] = [];

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.AGENTS_INBOX_FOLLOW]: followed,
    [ACT_KIND.AGENTS_INBOX_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  function Reader({ holder }: { readonly holder: AgentInboxScope | undefined }) {
    draws.push(useLiveRead(holderInboxQuery(holder)));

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

  const drawn = (holder: AgentInboxScope | undefined) =>
    createElement(HostDataProvider, props, createElement(Reader, { holder }));

  const page = await act(async () => create(drawn(undefined)));
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER });
  await act(async () => draws.at(-1)?.retry());
  expect(followed).not.toHaveBeenCalled();
  expect(retried).not.toHaveBeenCalled();

  await act(async () => page.update(drawn(PLAN)));
  expect(followed.mock.calls).toEqual([[PLAN]]);
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.LIVE, value: planned });

  await act(async () => page.update(drawn({ ...PLAN })));
  expect(followed).toHaveBeenCalledOnce();
  expect(stopped).not.toHaveBeenCalled();

  await act(async () => page.update(drawn(BUILD)));
  expect(followed).toHaveBeenLastCalledWith(BUILD);
  expect(stopped).toHaveBeenCalledOnce();
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () =>
    appState.write(
      snapshot({
        [LIVE_READ.HOLDER_INBOX]: {
          [INBOX_SCOPE_KIND.TASK]: { plan: { rows: planned }, build: { failed: true } },
        },
      }),
    ),
  );
  expect(draws.at(-1)?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => draws.at(-1)?.retry());
  expect(retried.mock.calls).toEqual([[BUILD]]);

  await act(async () => page.unmount());
  expect(followed).toHaveBeenCalledTimes(2);
  expect(stopped).toHaveBeenCalledTimes(2);
});
