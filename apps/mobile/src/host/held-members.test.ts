import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { appStateStore } from "@repo/host/app-state-slices";
import type { ActPortClient } from "@repo/host/contract";
import { HostDataProvider, type HostFollow } from "@repo/host/react";
import { taskListFollowing } from "@repo/host/task-list-following";
import { QueryClient } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { testAppState } from "../testing/host-data.js";
import { type HeldMembers, useHeldMembers } from "./held-members.js";

const WORKSPACE_ID = "workspace-1";

const ADA = { userId: "ada", name: "Ada", email: "ada@example.com", role: "member" } as const;

const RAJ = { userId: "raj", name: "Raj" } as const;

it("follows a workspace's members itself, and tries a failed read again", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());

  const lay = (workspaceMembers: AppStateSnapshot["workspaceMembers"]) =>
    appState.write(testAppState({ workspaceMembers }));

  lay({});
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.reject(new Error("refused")));

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]: followed,
    [ACT_KIND.WORKSPACE_MEMBERS_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return () => undefined;
  };

  let held: HeldMembers | undefined;

  function Reader() {
    held = useHeldMembers(WORKSPACE_ID);

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries a workspace's members alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const page = await act(async () =>
    create(createElement(HostDataProvider, props, createElement(Reader))),
  );

  expect(followed.mock.calls).toEqual([[{ workspaceId: WORKSPACE_ID }]]);
  expect(held).toMatchObject({ members: undefined, former: undefined, failed: false });

  await act(async () => lay({ [WORKSPACE_ID]: { failed: true } }));
  expect(held).toMatchObject({ members: undefined, former: undefined, failed: true });
  await act(async () => held?.retry());
  expect(retried.mock.calls).toEqual([[{ workspaceId: WORKSPACE_ID }]]);

  await act(async () => lay({ [WORKSPACE_ID]: { rows: { members: [ADA], former: [RAJ] } } }));
  expect(held).toMatchObject({ members: [ADA], former: [RAJ], failed: false });

  await act(async () => page.unmount());
});
