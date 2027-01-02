import type { AppStateSnapshot } from "@repo/host/app-state";
import { appStateStore } from "@repo/host/app-state-slices";
import { inProcessTransport } from "@repo/host/client";
import type { ActPortClient } from "@repo/host/contract";
import { HostDataProvider, HostReadProvider } from "@repo/host/react";
import { taskListFollowing } from "@repo/host/task-list-following";
import { QueryClient } from "@tanstack/react-query";
import { Effect, Scope } from "effect";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { testAppState } from "../testing/host-data.js";
import { type HeldMembers, useHeldMembers } from "./held-members.js";

type Assembly = Parameters<typeof inProcessTransport>[0]["assembly"];

const WORKSPACE_ID = "workspace-1";

const ADA = { userId: "ada", name: "Ada", email: "ada@example.com", role: "member" } as const;

const RAJ = { userId: "raj", name: "Raj" } as const;

it("follows a workspace's members itself, and tries a failed read again", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());

  const lay = (workspaceMembers: AppStateSnapshot["workspaceMembers"]) =>
    appState.write(testAppState({ workspaceMembers }));

  lay({});
  const followed = vi.fn(() => Effect.void);
  const retried = vi.fn(() => Effect.void);
  const taskList = taskListFollowing().collections;

  const handlers: Partial<Assembly["acts"]> = {
    WORKSPACE_MEMBERS_FOLLOW: { hold: followed, retry: retried },
  };

  const transport = Effect.runSync(
    inProcessTransport({
      assembly: {
        // SAFETY: this reader follows and retries a workspace's members alone.
        acts: handlers as Assembly["acts"],
        liveReads: { of: () => undefined },
        // SAFETY: this reader reads none of the Inbox's rows.
        inboxRows: {} as Assembly["inboxRows"],
      },
      state: { snapshot: appState.now, subscribe: appState.hear, taskList },
      report: (message) => expect.unreachable(message),
    }).pipe(Scope.provide(Scope.makeUnsafe())),
  );

  let held: HeldMembers | undefined;

  function Reader() {
    held = useHeldMembers(WORKSPACE_ID);

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader sends nothing on the port.
    acts: {} as ActPortClient,
    follows: () => () => undefined,
    appState,
    taskList,
  };

  const page = await act(async () =>
    create(
      createElement(
        HostDataProvider,
        props,
        createElement(HostReadProvider, { transport }, createElement(Reader)),
      ),
    ),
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
