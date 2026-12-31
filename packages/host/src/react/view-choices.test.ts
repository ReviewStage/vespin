import { LIVE_READ } from "@repo/features/live-wire";
import type { ViewChoiceLiveRow } from "@repo/features/view-choice-live";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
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
  useLiveRead,
  viewChoicesQuery,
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

const choices = (value: string): readonly ViewChoiceLiveRow[] => [
  { id: `choice-${value}`, key: VIEW_CHOICE_KEY.MANAGER_SORT, workspaceId: null, value },
];

it("reads an account's own view choices alone, following them unless the reader rests", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.VIEW_CHOICES_FOLLOW]: followed,
    [ACT_KIND.VIEW_CHOICES_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let accountId: string | undefined;
  let rests = true;
  let read: LiveReadHeld<readonly ViewChoiceLiveRow[]> | undefined;

  function Reader() {
    read = useLiveRead(viewChoicesQuery(accountId, rests ? { rests } : undefined));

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

  const drawn = () => createElement(HostDataProvider, props, createElement(Reader));
  const page = await act(async () => create(drawn()));
  const never = { standing: HELD_STANDING.NEVER };

  const write = (held: AppStateSnapshot[typeof LIVE_READ.VIEW_CHOICES]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.VIEW_CHOICES]: held })));

  await write({ grace: { rows: choices("grace") } });
  expect(read?.held).toEqual(never);

  accountId = "ada";
  await act(async () => page.update(drawn()));
  expect(read?.held).toEqual(never);

  await write({ ada: { rows: choices("ada") }, grace: { rows: choices("grace") } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: choices("ada") });
  expect(followed).not.toHaveBeenCalled();

  rests = false;
  await act(async () => page.update(drawn()));
  expect(followed.mock.calls).toEqual([[undefined]]);
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: choices("ada") });

  await write({ ada: { failed: true }, grace: { rows: choices("grace") } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[undefined]]);

  accountId = "grace";
  await act(async () => page.update(drawn()));
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: choices("grace") });
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
