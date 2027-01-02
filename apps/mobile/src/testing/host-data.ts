import { runModeFor } from "@repo/host";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { AppStateStore, initialAppState } from "@repo/host/client";
import type { ActPortClient } from "@repo/host/contract";
import { HostDataProvider } from "@repo/host/react";
import { taskListFollowing } from "@repo/host/task-list-following";
import type { QueryClient } from "@tanstack/react-query";
import { Context } from "effect";
import { createElement, type ReactElement } from "react";
import { appState } from "../host/use-app-state.js";

const RUN = {
  launch: { profile: "idle", captureMode: false, fixtureMode: false },
  runMode: runModeFor({ capture: false, fixture: false }),
  appVersion: "1.2.3",
  packaged: true,
  platform: "ios",
} as const;

export function testAppState(moved: Partial<AppStateSnapshot> = {}): AppStateSnapshot {
  return {
    ...initialAppState(RUN, false, []),
    window: { fullScreen: false },
    version: 1,
    ...moved,
  };
}

export function testAppStateStore(
  moved: Partial<ConstructorParameters<typeof AppStateStore>[0]> = {},
): AppStateStore {
  return new AppStateStore({ ...initialAppState(RUN, false, []), ...moved }, Context.empty());
}

const HOST = {
  // SAFETY: the hooks under test take their acts as arguments and call nothing on the port.
  acts: {} as ActPortClient,
  follows: () => () => undefined,
  appState,
  taskList: taskListFollowing().collections,
};

export function underHost(client: QueryClient, child: ReactElement): ReactElement {
  return createElement(HostDataProvider, { ...HOST, client }, child);
}
