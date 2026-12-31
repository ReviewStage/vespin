import { LIVE_READ } from "@repo/features/live-wire";
import type { McpClientsAnswer } from "@repo/features/mcp-client-wire";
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
  mcpClientsQuery,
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

const allowedBy = (accountId: string): McpClientsAnswer => ({
  serverUrl: "https://vespin.test/mcp",
  clients: [
    {
      clientId: `client-${accountId}`,
      name: "Editor",
      redirectUris: ["https://example.com/callback"],
      allowedAt: Date.UTC(2026, 0, 8),
      lastRefreshedAt: null,
    },
  ],
});

const ADA = allowedBy("ada");

const GRACE = allowedBy("grace");

it("follows one account's connected apps, tries a failed read again, lets go, and never reads another's", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const appState = appStateStore((tell) => tell());
  appState.write(snapshot());
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());
  const stopped = vi.fn<() => void>();

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.MCP_CLIENTS_FOLLOW]: followed,
    [ACT_KIND.MCP_CLIENTS_RETRY]: retried,
  };

  const follows: HostFollow = (open) => {
    void open();

    return stopped;
  };

  let read: LiveReadHeld<unknown> | undefined;

  function McpClients({ accountId }: { readonly accountId: string | undefined }) {
    read = useLiveRead(mcpClientsQuery(accountId));

    return null;
  }

  const props = {
    client: new QueryClient(),
    // SAFETY: this reader opens and retries connected apps alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: taskListFollowing().collections,
  };

  const drawn = (accountId: string | undefined) =>
    createElement(HostDataProvider, props, createElement(McpClients, { accountId }));

  const write = (clients: AppStateSnapshot[typeof LIVE_READ.MCP_CLIENTS]) =>
    act(async () => appState.write(snapshot({ [LIVE_READ.MCP_CLIENTS]: clients })));

  const page = await act(async () => create(drawn(undefined)));
  expect(followed).not.toHaveBeenCalled();
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await act(async () => page.update(drawn("ada")));
  expect(followed.mock.calls).toEqual([[undefined]]);

  await write({ grace: { rows: GRACE } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  await write({ ada: { failed: true }, grace: { rows: GRACE } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER_FAILED });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[undefined]]);

  await write({ ada: { rows: ADA }, grace: { rows: GRACE } });
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: ADA });

  await act(async () => page.update(drawn("grace")));
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: GRACE });
  expect(followed).toHaveBeenCalledTimes(2);
  expect(stopped).toHaveBeenCalledOnce();

  await act(async () => page.unmount());
  expect(stopped).toHaveBeenCalledTimes(2);
});
