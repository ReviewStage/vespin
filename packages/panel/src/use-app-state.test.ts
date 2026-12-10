// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { AppStateDelivery, AppStateSnapshot } from "@repo/host/app-state";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { fakeAppBridge } from "./testing/app-bridge.js";
import { deliveryOf, signedInAs, stateWith } from "./testing/app-state.js";
import {
  readAppState,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "./testing/copy-feedback.js";
import { appStateQuery, drawAhead, followAppState, useAppStateSlice } from "./use-app-state.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
}

async function window(first: AppStateSnapshot): Promise<{
  drawn: AppStateSnapshot[];
  deliver: (snapshot: AppStateSnapshot) => Promise<void>;
  push: (delivery: AppStateDelivery) => Promise<void>;
}> {
  const listeners = new Set<(delivery: AppStateDelivery) => void>();
  fakeAppBridge({
    requestAppState: () => Promise.resolve(structuredClone(first)),
    onAppState: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  });
  const drawn: AppStateSnapshot[] = [];

  function Reader(): null {
    const state = useQuery(appStateQuery).data;

    if (state) drawn.push(state);

    return null;
  }

  root = createRoot(document.createElement("div"));
  act(() => root?.render(withQueryClient(createElement(Reader))));
  await vi.waitFor(() => expect(drawn.length > 0).toBe(true));

  return {
    drawn,
    deliver: async (snapshot) => {
      act(() => {
        for (const listener of listeners) listener(structuredClone(deliveryOf(snapshot)));
      });
      await settle();
    },
    push: async (delivery) => {
      act(() => {
        for (const listener of listeners) listener(structuredClone(delivery));
      });
      await settle();
    },
  };
}

test("a delivery older than the document held is dropped", async () => {
  const first = stateWith({}, { version: 3 });
  const { drawn, push } = await window(first);
  const held = drawn.at(-1);

  await push({ version: 2, entries: { network: { online: false, reachable: true } } });
  assert.equal(drawn.at(-1), held);
});

test("a delivery heard after the window's second read is refused asks for the whole document again, rather than laying itself over the document an earlier read left", async () => {
  const before = signedInAs({ id: "user-ada", email: "ada@example.com", name: "Ada" });

  const after = {
    ...signedInAs({ id: "user-bo", email: "bo@example.com", name: "Bo" }),
    version: 3,
    network: { online: false, reachable: true },
  };

  const listeners = new Set<(delivery: AppStateDelivery) => void>();

  const answers = [
    () => Promise.resolve(before),
    () => Promise.reject(new Error("gone")),
    () => Promise.resolve(after),
  ];

  let reads = 0;
  fakeAppBridge({
    requestAppState: () => {
      reads += 1;

      return answers[reads - 1]?.() ?? Promise.resolve(after);
    },
    onAppState: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await readAppState();
  root = createRoot(document.createElement("div"));
  act(() => root?.render(withQueryClient(createElement("div"))));
  await settle();

  act(() => {
    for (const listener of listeners) {
      listener({ version: 3, entries: { network: { online: false, reachable: true } } });
    }
  });
  await settle();

  assert.equal(reads, 3, "the delivery asked for the whole document again");
  assert.deepEqual(testQueryClientNow().getQueryData(appStateQuery.queryKey), after);
});

test("a write drawn ahead that is refused leaves the window on the document main put back, though main delivered it before refusing", async () => {
  const placed = (position: string): AppStateSnapshot => {
    const state = stateWith({}, {});

    const section = {
      id: "section-launch",
      workspaceId: "workspace",
      title: "Launch",
      position,
      createdAt: 1,
    };

    return {
      ...state,
      tasks: {
        ...state.tasks,
        taskSections: { sections: [section], entries: [], agentEntries: [] },
      },
    };
  };

  const positionIn = (state: AppStateSnapshot | undefined) =>
    state?.tasks.taskSections?.sections[0]?.position;

  const { deliver } = await window(placed("a0"));
  const held = () => positionIn(testQueryClientNow().getQueryData(appStateQuery.queryKey));
  const { promise: refused, resolve: refuse } = Promise.withResolvers<boolean>();
  act(() => drawAhead(testQueryClientNow(), () => placed("a2"), refused));
  await settle();
  assert.equal(held(), "a2", "the write is drawn at once");

  await deliver({ ...placed("a0"), version: 2 });
  assert.equal(held(), "a2", "the write is drawn over main's document while it is asked");
  refuse(false);
  await settle();
  assert.equal(held(), "a0");
});

test("a slice whose select answers an equal value after a write keeps the value it drew", async () => {
  const first = stateWith({}, { version: 1, network: { online: true, reachable: true } });
  const onlineOf = (state: AppStateSnapshot) => ({ online: state.network.online });
  const drawn: { readonly online: boolean }[] = [];

  function Reader(): null {
    const answer = useAppStateSlice(onlineOf);

    if (answer !== undefined) drawn.push(answer);

    return null;
  }

  writeAppState(first);
  root = createRoot(document.createElement("div"));
  act(() => root?.render(withQueryClient(createElement(Reader))));
  await settle();
  act(() => writeAppState({ ...first, version: 2, network: { online: true, reachable: false } }));
  await settle();

  assert.equal(drawn.at(-1), drawn[0]);
});

test("a slice draws nothing once the document is removed", async () => {
  const onlineOf = (state: AppStateSnapshot) => ({ online: state.network.online });
  const drawn: ({ readonly online: boolean } | undefined)[] = [];

  function Reader(): null {
    drawn.push(useAppStateSlice(onlineOf));

    return null;
  }

  writeAppState(stateWith({}, { version: 1, network: { online: true, reachable: true } }));
  root = createRoot(document.createElement("div"));
  act(() => root?.render(withQueryClient(createElement(Reader))));
  await settle();
  act(() => testQueryClientNow().removeQueries({ queryKey: appStateQuery.queryKey }));
  await settle();

  assert.deepEqual([drawn[0], drawn.at(-1)], [{ online: true }, undefined]);
});

test("a window following the host reads the whole document once, so no second read moves the host's baseline under the follow", async () => {
  let reads = 0;
  const answer = Promise.withResolvers<AppStateSnapshot>();
  fakeAppBridge({
    requestAppState: () => {
      reads += 1;

      return answer.promise;
    },
    onAppState: () => () => undefined,
  });
  const following = followAppState(new QueryClient());

  await settle();
  answer.resolve(stateWith({}, { version: 3 }));
  await following.written;
  await settle();
  following.stop();

  assert.equal(reads, 1);
});
