import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import type { AppStateSnapshot, AppWorkspaceInvitation } from "../app-state.js";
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
  workspaceInvitationsQuery,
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

const invitedTo = (workspaceId: string, email: string): readonly AppWorkspaceInvitation[] => [
  {
    id: `invite-${workspaceId}`,
    email,
    role: WORKSPACE_ROLE.MEMBER,
    expiresAt: "2026-01-08T00:00:00.000Z",
    acceptUrl: `https://example.com/accept/${workspaceId}`,
  },
];

const ACME = invitedTo("acme", "dana@example.com");

const OTHER = invitedTo("other", "raj@example.com");

it("follows one workspace's invitations, tries a failed read again, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.WORKSPACE_INVITATIONS_FOLLOW]: followed,
    [ACT_KIND.WORKSPACE_INVITATIONS_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<unknown> | undefined;

  function Invitations({ workspaceId }: { readonly workspaceId: string | undefined }) {
    read = useLiveRead(workspaceInvitationsQuery(workspaceId));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries a workspace's invitations alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (workspaceId: string | undefined) =>
    createElement(HostDataProvider, props, createElement(Invitations, { workspaceId }));

  const write = (invitations: AppStateSnapshot[typeof LIVE_READ.WORKSPACE_INVITATIONS]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.WORKSPACE_INVITATIONS]: invitations })));

  const page = await act(async () => create(drawn(undefined)));
  expect(followed).not.toHaveBeenCalled();
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn("acme")));
  expect(followed.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await write({ other: { rows: OTHER } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ acme: { failed: true }, other: { rows: OTHER } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[{ workspaceId: "acme" }]]);

  await write({ acme: { rows: ACME }, other: { rows: OTHER } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ACME });

  await act(async () => page.update(drawn("other")));
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: OTHER });
  expect(followed).toHaveBeenLastCalledWith({ workspaceId: "other" });
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
