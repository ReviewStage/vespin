import type { AgentPage } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { agentGoneFacts } from "@repo/features/shown-agent-read";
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
import { PAGE } from "../testing/agents-subject.js";
import { TEST_RUN } from "../testing/app-state.js";
import {
  HostDataProvider,
  type HostFollow,
  type LiveReadHeld,
  shownAgentQuery,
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

const ADA: AgentPage = { ...PAGE, id: "ada" };

const GRACE: AgentPage = { ...PAGE, id: "grace" };

const GONE = agentGoneFacts(undefined);

it("follows one shown agent, tries a failed read again, lets go, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.AGENTS_SHOWN_FOLLOW]: followed,
    [ACT_KIND.AGENTS_SHOWN_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<AgentPage> | undefined;

  function Agent({ agentId }: { readonly agentId: string | undefined }) {
    read = useLiveRead(shownAgentQuery(agentId));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries a shown agent alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (agentId: string | undefined) =>
    createElement(HostDataProvider, props, createElement(Agent, { agentId }));

  const write = (agents: AppStateSnapshot[typeof LIVE_READ.SHOWN_AGENTS]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.SHOWN_AGENTS]: agents })));

  const page = await act(async () => create(drawn(undefined)));
  await write({ ada: { rows: ADA } });
  await act(async () => read?.retry());
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
  expect(followed).not.toHaveBeenCalled();
  expect(retried).not.toHaveBeenCalled();

  await act(async () => page.update(drawn("ada")));
  expect(followed.mock.calls).toEqual([[{ agentId: "ada" }]]);
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ADA });

  await write({ grace: { rows: GRACE } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ ada: { failed: true, cause: GONE }, grace: { rows: GRACE } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED, cause: GONE });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[{ agentId: "ada" }]]);

  await act(async () => page.update(drawn("grace")));
  expect(stopped).toHaveBeenCalledOnce();
  expect(followed.mock.calls).toEqual([[{ agentId: "ada" }], [{ agentId: "grace" }]]);
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: GRACE });

  await act(async () => page.update(drawn(undefined)));
  expect(stopped).toHaveBeenCalledTimes(2);
  expect(followed).toHaveBeenCalledTimes(2);
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
