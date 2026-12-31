// @vitest-environment jsdom

import type { AgentSuggestion } from "@repo/features/agent-suggestion-live";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateDelivery } from "@repo/host/app-state";
import type { LiveReadEvent, PortActResult } from "@repo/host/contract";
import { HELD_STANDING, type HeldRead } from "@repo/host/held-read";
import { liveReadQuery, useRead, useShellState } from "@repo/host/react";
import type { ShellState } from "@repo/host/read-transport";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { PanelRoot } from "./panel-root.js";
import { queryClient } from "./query-client.js";
import { fakeActPort, fakeAppBridge } from "./testing/app-bridge.js";
import { signedInAs } from "./testing/app-state.js";
import { followAppState } from "./use-app-state.js";

const AGENT_ID = "agent-1";

const FIRST = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

const STORED: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Merge it." }];

const STREAMED: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Ship it." }];

const selectOnline = (shell: ShellState) => shell.network.online;

const suggestionQuery = liveReadQuery(LIVE_READ.AGENT_SUGGESTION, {
  ids: [AGENT_ID],
  follow: {
    kind: ACT_KIND.AGENTS_SUGGESTION_FOLLOW,
    retry: ACT_KIND.AGENTS_SUGGESTION_RETRY,
    key: { agentId: AGENT_ID },
  },
});

let root: Root | undefined;
let stopFollowing: (() => void) | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  stopFollowing?.();
  queryClient.clear();
});

function suggestionStream() {
  const events = new TransformStream<LiveReadEvent, LiveReadEvent>();
  const writer = events.writable.getWriter();
  const reader = events.readable.getReader();
  const closed = vi.fn<() => void>();

  const stream: AsyncIteratorObject<LiveReadEvent, undefined, unknown> = {
    next: async () => {
      const read = await reader.read();

      return read.done ? { done: true, value: undefined } : { done: false, value: read.value };
    },
    return: async () => {
      closed();

      return { done: true, value: undefined };
    },
    [Symbol.asyncIterator]: () => stream,
    [Symbol.asyncDispose]: async () => undefined,
  };

  return {
    // SAFETY: the window reads oRPC's stream as an async iterator alone, which this is.
    stream: stream as PortActResult<typeof ACT_KIND.AGENTS_SUGGESTION_FOLLOW>,
    closed,
    tell: (event: LiveReadEvent) => writer.write(event),
  };
}

test("a mounted panel reads the shell and a live read through its transport, and lets the follow go when it unmounts", async () => {
  const listeners = new Set<(delivery: AppStateDelivery) => void>();
  fakeAppBridge({
    requestAppState: () => Promise.resolve(FIRST),
    onAppState: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  });
  const { stream, closed, tell } = suggestionStream();
  const asked = vi.fn<(key: { readonly agentId: string }) => void>();
  fakeActPort({
    [ACT_KIND.AGENTS_SUGGESTION_FOLLOW]: (key) => {
      asked(key);

      return Promise.resolve(stream);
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
      createElement(PanelRoot, {
        failure: "The panel failed.",
        onReload: () => undefined,
        taskList: following.taskList,
        children: createElement(Reader),
      }),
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

  await act(() => tell({ slice: LIVE_READ.AGENT_SUGGESTION, read: { rows: STREAMED } }));
  await vi.waitFor(() =>
    expect(suggestion).toEqual({ standing: HELD_STANDING.LIVE, value: STREAMED }),
  );
  expect(asked.mock.calls).toEqual([[{ agentId: AGENT_ID }]]);

  act(() => root?.unmount());
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
});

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
