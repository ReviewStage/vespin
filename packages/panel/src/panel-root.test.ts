// @vitest-environment jsdom

import type { AgentSuggestion } from "@repo/features/agent-suggestion-live";
import { PRODUCT_EVENT } from "@repo/features/analytics";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateDelivery } from "@repo/host/app-state";
import { HELD_STANDING, type HeldRead } from "@repo/host/held-read";
import { agentSuggestionQuery, useRead, useShellState } from "@repo/host/react";
import type { ShellState } from "@repo/host/read-transport";
import { appSettingsWire, settingsView } from "@repo/settings/testing";
import { act, createElement, Fragment, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { PanelRoot } from "./panel-root.js";
import { queryClient } from "./query-client.js";
import { fakeActPort, fakeAppBridge } from "./testing/app-bridge.js";
import { fakeAppPlatform } from "./testing/app-platform.js";
import { signedInAs } from "./testing/app-state.js";
import { liveStreams } from "./testing/live-streams.js";
import { appStateQuery, followAppState } from "./use-app-state.js";
import { useSessionReplay } from "./use-startup-work.js";

const AGENT_ID = "agent-1";

const FIRST = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

const STORED: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Merge it." }];

const STREAMED: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Ship it." }];

const selectOnline = (shell: ShellState) => shell.network.online;

const suggestionQuery = agentSuggestionQuery(AGENT_ID);

let root: Root | undefined;
let stopFollowing: (() => void) | undefined;
let uninstallPlatform: (() => void) | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  stopFollowing?.();
  uninstallPlatform?.();
  uninstallPlatform = undefined;
  queryClient.clear();
});

test.each([
  ["a mounted panel", Fragment],
  ["a panel whose effects StrictMode runs twice", StrictMode],
])(
  "%s reads the shell and a live read through its transport, and lets the follow go when it unmounts",
  async (_, mode) => {
    const listeners = new Set<(delivery: AppStateDelivery) => void>();
    fakeAppBridge({
      requestAppState: () => Promise.resolve(FIRST),
      onAppState: (listener) => {
        listeners.add(listener);

        return () => listeners.delete(listener);
      },
    });
    const { open, follow } = liveStreams<typeof ACT_KIND.AGENTS_SUGGESTION_FOLLOW>();
    const asked = vi.fn<(key: { readonly agentId: string }) => void>();
    fakeActPort({
      [ACT_KIND.AGENTS_SUGGESTION_FOLLOW]: (key) => {
        asked(key);

        return Promise.resolve(follow());
      },
    });

    const following = followAppState(queryClient);
    stopFollowing = following.stop;
    await following.written;

    let online: boolean | undefined;
    let suggestion: HeldRead<readonly AgentSuggestion[]> | undefined;

    function Reader(): null {
      online = useShellState(selectOnline);
      suggestion = useRead(suggestionQuery);

      return null;
    }

    root = createRoot(document.createElement("div"));
    act(() =>
      root?.render(
        createElement(
          mode,
          null,
          createElement(PanelRoot, {
            failure: "The panel failed.",
            onReload: () => undefined,
            taskList: following.taskList,
            children: createElement(Reader),
          }),
        ),
      ),
    );
    expect(online).toBe(true);
    expect(suggestion).toEqual({ standing: HELD_STANDING.NEVER });

    const deliver = (delivery: AppStateDelivery) => {
      for (const listener of listeners) listener(delivery);
    };

    act(() =>
      deliver({
        version: 2,
        entries: {
          network: { online: false, reachable: false },
          [LIVE_READ.AGENT_SUGGESTION]: { [AGENT_ID]: { rows: STORED } },
        },
      }),
    );
    await vi.waitFor(() => expect(online).toBe(false));
    expect(suggestion).toEqual({ standing: HELD_STANDING.LIVE, value: STORED });

    await vi.waitFor(() => expect(open.size).toBe(1));
    await act(async () => {
      for (const tell of open) {
        await tell({ slice: LIVE_READ.AGENT_SUGGESTION, read: { rows: STREAMED } });
      }
    });
    await vi.waitFor(() =>
      expect(suggestion).toEqual({ standing: HELD_STANDING.LIVE, value: STREAMED }),
    );
    expect(asked).toHaveBeenLastCalledWith({ agentId: AGENT_ID });

    act(() => root?.unmount());
    await vi.waitFor(() => expect(open.size).toBe(0));
  },
);

test("a panel whose first document never arrived still draws", () => {
  fakeAppBridge({});
  const following = followAppState(queryClient);
  stopFollowing = following.stop;
  const container = document.createElement("div");
  root = createRoot(container);
  act(() =>
    root?.render(
      createElement(PanelRoot, {
        failure: "The panel failed.",
        onReload: () => undefined,
        taskList: following.taskList,
        children: "Drawn",
      }),
    ),
  );

  expect(container.textContent).toBe("Drawn");
});

test.each([
  ["on its first draw", true, [{ permitted: true }]],
  [
    "as it draws usage data turned off",
    false,
    [
      { permitted: true, workspaceId: "workspace-1" },
      { permitted: false, workspaceId: "workspace-1" },
    ],
  ],
])(
  "a panel that fails %s is counted under the usage data setting as it stands",
  async (_, firstDraw, applied) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const told: unknown[] = [];
    uninstallPlatform = fakeAppPlatform({
      recordSurfaceEvent: (name, properties) => void told.push({ name, properties }),
      applySessionReplay: ({ permitted, workspaceId }) =>
        void told.push({ permitted, ...(workspaceId ? { workspaceId } : undefined) }),
    });

    const sharing = (usageData: boolean) => ({
      ...FIRST,
      run: { ...FIRST.run, packaged: true },
      settings: appSettingsWire(settingsView({ usageData })),
      sessionReplay: {
        permitted: true,
        halted: false,
        accountId: firstDraw ? "user-first" : "user-dana",
      },
    });

    fakeAppBridge({
      requestAppState: () => Promise.resolve(sharing(true)),
      onAppState: () => () => undefined,
    });
    const following = followAppState(queryClient);
    stopFollowing = following.stop;
    await following.written;

    function Surface({ broken }: { readonly broken: boolean }): null {
      const { run, sessionReplay } = sharing(true);
      useSessionReplay(run, sessionReplay, true, "workspace-1");

      if (broken) throw new Error("/Users/dana/secret.ts could not be read");

      return null;
    }

    const container = document.createElement("div");
    const opened = createRoot(container);
    root = opened;

    const draw = (broken: boolean) =>
      act(() =>
        opened.render(
          createElement(PanelRoot, {
            failure: "The panel failed.",
            onReload: () => undefined,
            taskList: following.taskList,
            children: createElement(Surface, { broken }),
          }),
        ),
      );

    if (!firstDraw) {
      draw(false);
      act(() => void queryClient.setQueryData(appStateQuery.queryKey, sharing(false)));
    }

    draw(true);

    expect(container.textContent).toContain("The panel failed.");
    expect(told).toEqual([
      ...applied,
      {
        name: PRODUCT_EVENT.APP_ERROR_BOUNDARY,
        properties: { surface: "panel", recovered: false },
      },
    ]);
  },
);
