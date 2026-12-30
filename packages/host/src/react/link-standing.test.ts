import type { GitHubRepositoryIssueAnswer } from "@repo/features/github-repositories-wire";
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
import { HostDataProvider, type HostFollow, linkStandingQuery, useHeldList } from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const snapshot = (moved: Partial<AppStateSnapshot> = {}): AppStateSnapshot => ({
  ...initialAppState(TEST_RUN, false, []),
  window: { fullScreen: false },
  version: 1,
  ...moved,
});

const ISSUE = "https://github.com/acme/app/issues/1";
const PULL = "https://github.com/acme/app/pull/2";
const OTHER = "https://github.com/acme/app/issues/3";
const NO_ISSUE: GitHubRepositoryIssueAnswer = { issue: null };

it("reads a changing list of links in one workspace, and follows none before it is known", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const stopped = vi.fn<() => void>();
  const acts: Partial<ActPortClient> = { [ACT_KIND.TASKS_LINK_STANDING_FOLLOW]: followed };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let workspaceId: string | undefined;
  let links = [ISSUE, PULL];
  let helds: ReturnType<typeof useHeldList<typeof LIVE_READ.LINK_STANDINGS>> = [];

  function Links() {
    helds = useHeldList(links.map((link) => linkStandingQuery(workspaceId, link)));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens a link's standing alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = () => createElement(HostDataProvider, props, createElement(Links));
  const page = await act(async () => create(drawn()));
  const never = { standing: HELD_STANDING.NEVER };
  const read = { standing: HELD_STANDING.LIVE, value: NO_ISSUE };

  expect(followed).not.toHaveBeenCalled();
  expect(helds).toEqual([never, never]);

  workspaceId = "acme";
  await act(async () => page.update(drawn()));
  expect(followed.mock.calls).toEqual([
    [{ workspaceId: "acme", address: ISSUE }],
    [{ workspaceId: "acme", address: PULL }],
  ]);

  await act(async () =>
    appState.write(
      snapshot({
        [LIVE_READ.LINK_STANDINGS]: {
          acme: { [ISSUE]: { rows: NO_ISSUE } },
          other: { [PULL]: { rows: NO_ISSUE } },
        },
      }),
    ),
  );
  expect(helds).toEqual([read, never]);

  const before = helds;
  await act(async () => page.update(drawn()));
  expect(helds).toBe(before);

  links = [OTHER, ISSUE];
  await act(async () => page.update(drawn()));
  expect(helds).toEqual([never, read]);
  expect(followed).toHaveBeenCalledTimes(3);
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(3);
});
