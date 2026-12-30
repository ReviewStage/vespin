import type { AppStateSnapshot } from "@repo/host/app-state";
import { createMemoryHistory } from "@tanstack/react-router";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { AppPlatform } from "../app-platform.js";
import { fakeAppBridge, fakeAppBridgeCalls } from "./app-bridge.js";
import { DESKTOP_LINKS, fakeAppPlatform, QUIET_PANEL } from "./app-platform.js";
import {
  actInTest,
  readAppState,
  settleQueries,
  withQueryClient,
  writeAppState,
} from "./copy-feedback.js";
import { type TestWindowRouter, windowRouter } from "./window-router.js";

const FLUSHES = 8;

const ROUTE_LOAD_ROUNDS = 80;

let root: Root | undefined;

let shown: TestWindowRouter | undefined;

export async function settleWindow(): Promise<void> {
  for (let flush = 0; flush < FLUSHES; flush += 1) {
    await settleQueries();
    await actInTest(async () => undefined);
  }
}

async function settleVisit(router: TestWindowRouter): Promise<void> {
  for (let round = 0; round < ROUTE_LOAD_ROUNDS; round += 1) {
    await settleWindow();

    if (router.pendingAt() === undefined) return;
  }

  throw new Error(
    `The window's route to ${String(router.pendingAt())} was still loading ${String(ROUTE_LOAD_ROUNDS)} settles after its visit.`,
  );
}

export function layAppState(
  patch: (now: AppStateSnapshot) => Partial<AppStateSnapshot>,
): Promise<void> {
  return readAppState().then((now) => {
    act(() => writeAppState({ ...now, ...patch(now), version: now.version + 1 }));
  });
}

export async function drawAppWindow(
  platform: Partial<AppPlatform> = {},
): Promise<(address: string) => Promise<void>> {
  fakeAppBridge({
    ...fakeAppBridgeCalls(),
    onShowLink: () => () => undefined,
    onChime: () => () => undefined,
    notifyReady: () => () => undefined,
    onVoiceCallPress: () => () => undefined,
    onSharePicker: () => () => undefined,
  });

  fakeAppPlatform({
    ...QUIET_PANEL,
    ...DESKTOP_LINKS,
    applySessionReplay: () => undefined,
    ...platform,
  });
  const router = windowRouter(createMemoryHistory({ initialEntries: ["/app"] }));
  shown = router;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(router.drawn())));
  await settleWindow();

  return async (address: string) => {
    act(() => router.history.push(address));
    await settleVisit(router);
  };
}

export async function stepAppWindowBack(): Promise<string> {
  const router = shown;

  if (router === undefined) throw new Error("The app window is drawn before it steps back.");
  act(() => router.history.back());
  await settleVisit(router);

  return router.history.location.pathname;
}

export function appWindowAt(): string | undefined {
  return shown?.history.location.pathname;
}

export function letAppWindowGo(): void {
  act(() => root?.unmount());
  root = undefined;
  shown = undefined;
}
