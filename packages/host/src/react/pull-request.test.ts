import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement, useEffect } from "react";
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
  pullRequestChecksQuery,
  pullRequestConversationQuery,
  pullRequestPublishedQuery,
  pullRequestQuery,
  reviewOptionsQuery,
  useFollowHold,
  useHeld,
  useReadAgain,
} from "./index.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

const KEY = { workspaceId: "acme", repository: "acme/web", number: 42 };

const RESTS = { rests: true } as const;

const failed = { acme: { "acme/web": { 42: { failed: true } } } } as const;

const cases = [
  [PULL_REQUEST_PART.PULL_REQUEST, LIVE_READ.REPOSITORY_PULL_REQUEST, pullRequestQuery],
  [PULL_REQUEST_PART.CHECKS, LIVE_READ.REPOSITORY_PULL_REQUEST_CHECKS, pullRequestChecksQuery],
  [
    PULL_REQUEST_PART.CONVERSATION,
    LIVE_READ.REPOSITORY_PULL_REQUEST_CONVERSATION,
    pullRequestConversationQuery,
  ],
  [
    PULL_REQUEST_PART.PUBLISHED,
    LIVE_READ.REPOSITORY_PULL_REQUEST_PUBLISHED,
    pullRequestPublishedQuery,
  ],
  [PULL_REQUEST_PART.REVIEW_OPTIONS, LIVE_READ.REPOSITORY_REVIEW_OPTIONS, reviewOptionsQuery],
] as const;

it.each(cases)(
  "reads a pull request's %s at rest, asks it again, and follows it only while a hold stands",
  async (part, slice, query) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const appState = appStateStore((tell) => tell());

    const state: AppStateSnapshot = {
      ...initialAppState(TEST_RUN, false, []),
      window: { fullScreen: false },
      version: 1,
      [slice]: failed,
    };

    appState.write(state);
    const followed = vi.fn(() => new Promise<never>(() => undefined));
    const refusal = new Error("refused");
    const retried = vi.fn(() => Promise.reject(refusal));
    const stopped = vi.fn<() => void>();

    const acts: Partial<ActPortClient> = {
      [ACT_KIND.PULL_REQUESTS_PART_FOLLOW]: followed,
      [ACT_KIND.PULL_REQUESTS_PART_RETRY]: retried,
    };

    const follows: HostFollow = (open) => {
      void open();

      return stopped;
    };

    let held: unknown;
    let again: () => Promise<void> = () => Promise.resolve();

    function Reader() {
      const readAgain = useReadAgain();
      held = useHeld<typeof slice>(query(KEY, RESTS));
      again = () => readAgain<typeof slice>(query(KEY));

      return null;
    }

    function Follow() {
      const hold = useFollowHold();
      useEffect(() => hold(query(KEY)), [hold]);

      return null;
    }

    const props = {
      client: new QueryClient(),
      // SAFETY: these readers open and retry a pull request's parts alone.
      acts: acts as ActPortClient,
      follows,
      appState,
      taskList: taskListFollowing().collections,
    };

    const page = (follow: boolean) =>
      createElement(
        HostDataProvider,
        props,
        createElement(Reader),
        follow ? createElement(Follow) : null,
      );

    const drawn = await act(async () => create(page(false)));
    expect(held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
    await expect(again()).rejects.toBe(refusal);
    expect(retried.mock.calls).toEqual([[{ part, ...KEY }]]);
    expect(followed).not.toHaveBeenCalled();

    await act(async () => drawn.update(page(true)));
    expect(followed.mock.calls).toEqual([[{ part, ...KEY }]]);
    await act(async () => drawn.update(page(false)));
    expect(stopped).toHaveBeenCalledOnce();
    await act(async () => drawn.unmount());
  },
);
