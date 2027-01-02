// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { TASKS_READ } from "@repo/features/tasks-view";
import type { AppStateDelivery, AppStateRead, AppStateSnapshot } from "@repo/host/app-state";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { installSyncTelemetry } from "./sync-telemetry.js";
import { fakeAppBridge } from "./testing/app-bridge.js";
import { deliveryOf, signedInAs, stateWith } from "./testing/app-state.js";
import {
  readAppState,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "./testing/copy-feedback.js";
import {
  type AppStateFollowing,
  appStateQuery,
  followAppState,
  useAppStateSlice,
} from "./use-app-state.js";

let root: Root | undefined;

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

test("a slice whose select answers an equal value after a write keeps the value it drew", async () => {
  const first = stateWith({}, { version: 1, network: { online: true, reachable: true } });
  const onlineOf = (state: AppStateSnapshot) => ({ online: state.network.online });
  const drawn: { readonly online: boolean }[] = [];

  function Reader(): null {
    const answer = useAppStateSlice(onlineOf);

    if (answer !== undefined) drawn.push(answer);

    return null;
  }

  fakeAppBridge({});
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

function agent(id: string): ListedAgent {
  return {
    id,
    taskId: null,
    model: "claude-opus-5-5",
    effort: "high",
    title: id,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: "workspace",
    repository: null,
  };
}

async function following(read: AppStateRead, early?: AppStateDelivery): Promise<AppStateFollowing> {
  const answer = Promise.withResolvers<AppStateRead>();
  const listeners = new Set<(delivery: AppStateDelivery) => void>();
  fakeAppBridge({
    requestAppState: () => answer.promise,
    onAppState: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  });
  const followed = followAppState(new QueryClient());

  if (early !== undefined) for (const listener of listeners) listener(early);
  answer.resolve(read);
  await followed.written;

  return followed;
}

function listRead(listStatus: AppStateSnapshot["tasks"]["listStatus"]): AppStateSnapshot {
  const state = stateWith({}, { version: 3 });

  return { ...state, tasks: { ...state.tasks, listStatus } };
}

test("a task list whose first read failed counts as loaded, and one still being read does not", async () => {
  const taskList = { tasks: [] };
  const failed = await following({ ...listRead(TASKS_READ.FAILED), taskList });
  const reading = await following({ ...listRead(TASKS_READ.READING), taskList });

  assert.equal(failed.taskList.standing.loaded(), true);
  assert.equal(reading.taskList.standing.loaded(), false);
  failed.stop();
  reading.stop();
});

test("a long task list counts as loaded only once an update heard during its read is in", async () => {
  const taskAgents = Array.from({ length: 250 }, (_, at) => agent(`agent-${at}`));

  const followed = await following(
    { ...listRead(TASKS_READ.READY), taskList: { tasks: [], taskAgents } },
    {
      version: 4,
      entries: {},
      taskList: { version: 4, moved: [{ key: ["taskAgents"], rows: [{ ...agent("early") }] }] },
    },
  );

  const { agents, standing } = followed.taskList;
  const heldOnceLoaded = Promise.withResolvers<boolean>();
  assert.equal(standing.loaded(), false);
  standing.whenLoaded(() => heldOnceLoaded.resolve(agents.has("early")));

  assert.equal(await heldOnceLoaded.promise, true);
  followed.stop();
});

test("sharing a document over 50ms is reported, and a quicker one is not", () => {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const distribution = vi.fn();
  const ignored = () => undefined;
  const uninstall = installSyncTelemetry({ count: ignored, gauge: ignored, distribution });
  const { structuralSharing } = appStateQuery;
  assert.ok(Predicate.isFunction(structuralSharing));

  const sharedIn = (milliseconds: number) =>
    structuralSharing(
      { version: 1 },
      {
        get version() {
          now += milliseconds;

          return 2;
        },
      },
    );

  sharedIn(20);
  expect(distribution).not.toHaveBeenCalled();
  sharedIn(60);
  expect(distribution.mock.calls).toEqual([
    [
      "host.delivery.slow",
      expect.any(Number),
      { unit: "millisecond", attributes: { phase: "share_app_state" } },
    ],
  ]);
  uninstall();
});
