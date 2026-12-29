import { AsyncIteratorClass } from "@orpc/client";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { expect, it, vi } from "vitest";
import { type HeldMembers, useHeldMembersOver } from "./held-members.js";
import { appState } from "./use-app-state.js";

const WORKSPACE_ID = "workspace-1";

const ADA = { userId: "ada", name: "Ada", email: "ada@example.com", role: "member" } as const;

it("fills a workspace's members where no other screen follows them", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const client = new QueryClient();

  const lay = (workspaceMembers: AppStateSnapshot["workspaceMembers"]) =>
    // SAFETY: the store and the hook read only the run and the members' slice of the document.
    appState.write({ run: { fixtureMode: false }, workspaceMembers } as AppStateSnapshot);

  lay({});

  const acts = {
    [ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]: async ({ workspaceId }: { workspaceId: string }) => {
      lay({ [workspaceId]: { rows: { members: [ADA] } } });

      return new AsyncIteratorClass<never, unknown, void>(
        async () => ({ done: true, value: undefined }),
        async () => {},
      );
    },
    [ACT_KIND.WORKSPACE_MEMBERS_RETRY]: async () => undefined,
  };

  let held: HeldMembers | undefined;

  function Reader() {
    held = useHeldMembersOver(acts, WORKSPACE_ID);

    return null;
  }

  await act(async () => {
    create(createElement(QueryClientProvider, { client }, createElement(Reader)));
  });

  expect(held?.members).toEqual([ADA]);
});
