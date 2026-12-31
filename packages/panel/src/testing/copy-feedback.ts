import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  notifyManager,
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import {
  act,
  createContext,
  createElement,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";
import { useDraftsOwner } from "../composer-drafts.js";
import { PanelHostData } from "../host-data.js";
import { PanelHostRead } from "../host-read.js";
import { IntegrationStatusesProvider } from "../integration-statuses.js";
import { LiveReadSubscription } from "../live-reads.js";
import { appStateQuery, followAppState } from "../use-app-state.js";
import { seedLanded } from "./landed-reads.js";

function freshQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { networkMode: "always", retry: false },
      mutations: { networkMode: "always" },
    },
  });

  client.setQueryDefaults(appStateQuery.queryKey, { enabled: false });

  seedLanded(client);

  return client;
}

let testQueryClient = freshQueryClient();

function NoOneSignedIn(): null {
  useDraftsOwner(undefined);

  return null;
}

let draftsRoot: Root | undefined;

function standDraftsOwner(): void {
  if (draftsRoot !== undefined || typeof document === "undefined") return;
  const root = createRoot(document.createElement("div"));
  draftsRoot = root;
  act(() => root.render(createElement(NoOneSignedIn)));
}

let testSignal: AbortSignal | undefined;

let openAct: Promise<void> = Promise.resolve();

export async function actInTest(callback: () => Promise<void>): Promise<void> {
  const signal = testSignal;
  signal?.throwIfAborted();
  openAct = (async () => await act(callback))();
  await openAct;
  signal?.throwIfAborted();
}

beforeEach(({ signal }) => {
  testSignal = signal;
  testQueryClient = freshQueryClient();
});

afterEach(async ({ signal }) => {
  if (signal.aborted) await Promise.allSettled([openAct]);
  testQueryClient.clear();

  if (draftsRoot !== undefined) act(() => window.dispatchEvent(new Event("pagehide")));
  act(() => draftsRoot?.unmount());
  draftsRoot = undefined;
});

const OnTestClient = createContext(false);

function TestAppStateSubscription({ children }: { children: ReactNode }): ReactElement {
  if (useContext(OnTestClient)) {
    throw new Error("withQueryClient is nested in another: draw the tree through one.");
  }

  const client = useQueryClient();
  const [following] = useState(() => followAppState(client));

  useEffect(() => {
    following.written.catch((cause: unknown) => {
      console.error("The window's state could not be read; the next delivery asks again.", cause);
    });

    return following.stop;
  }, [following]);

  return createElement(
    PanelHostData,
    { client, taskList: following.taskList },
    createElement(
      PanelHostRead,
      { client, taskList: following.taskList },
      createElement(LiveReadSubscription),
      children,
    ),
  );
}

export function withQueryClient(element: ReactNode): ReactElement {
  standDraftsOwner();

  return createElement(
    QueryClientProvider,
    { client: testQueryClient },
    createElement(
      TestAppStateSubscription,
      null,
      createElement(
        OnTestClient.Provider,
        { value: true },
        createElement(IntegrationStatusesProvider, null, element),
      ),
    ),
  );
}

export async function settledWrites(): Promise<void> {
  await vi.waitFor(() => {
    if (testQueryClient.isMutating() > 0) throw new Error("A write is still out.");
  });

  for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
}

export function testQueryClientNow(): QueryClient {
  return testQueryClient;
}

export function writeAppState(document: AppStateSnapshot): void {
  testQueryClient.setQueryData(appStateQuery.queryKey, document);
}

export function readAppState(): Promise<AppStateSnapshot> {
  return testQueryClient.ensureQueryData(appStateQuery);
}

const PLATFORM_SET_TIMEOUT = globalThis.setTimeout;

const NOTIFY_ROUNDS = 3;

export async function settleQueries(between?: () => Promise<void>): Promise<void> {
  if (globalThis.setTimeout !== PLATFORM_SET_TIMEOUT) return;

  for (let round = 0; round < NOTIFY_ROUNDS; round += 1) {
    const notified = Promise.withResolvers<void>();
    notifyManager.schedule(() => notified.resolve());
    await actInTest(() => notified.promise);
    await between?.();
  }
}

export async function settle(): Promise<void> {
  await actInTest(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

const FAKE_NOTIFY_STEP_MILLIS = 1;

export async function advanceFakeTimers(millis: number): Promise<void> {
  await actInTest(async () => {
    await vi.advanceTimersByTimeAsync(millis);
  });

  for (let round = 0; round < NOTIFY_ROUNDS; round += 1) {
    await actInTest(async () => {
      await vi.advanceTimersByTimeAsync(FAKE_NOTIFY_STEP_MILLIS);
    });
  }
}
