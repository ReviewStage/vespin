import type { AppStateSnapshot } from "@repo/host/app-state";
import { createMemoryHistory } from "@tanstack/react-router";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { fakeAppBridge, fakeAppBridgeCalls } from "./app-bridge.js";
import { DESKTOP_LINKS, fakeAppPlatform, QUIET_PANEL } from "./app-platform.js";
import { readAppState, settleQueries, withQueryClient, writeAppState } from "./copy-feedback.js";
import { type TestWindowRouter, windowRouter } from "./window-router.js";

const FLUSHES = 8;

const ROUTE_LOAD_MS = 2_000;

let root: Root | undefined;

export async function settleWindow(): Promise<void> {
  for (let flush = 0; flush < FLUSHES; flush += 1) {
    await settleQueries();
    await act(async () => undefined);
  }
}

async function settleVisit(router: TestWindowRouter): Promise<void> {
  const deadline = performance.now() + ROUTE_LOAD_MS;
  await settleWindow();

  for (let pending = router.pendingAt(); pending !== undefined; pending = router.pendingAt()) {
    if (performance.now() > deadline) {
      throw new Error(
        `The window's route to ${pending} was still loading ${String(ROUTE_LOAD_MS)} ms after its visit.`,
      );
    }

    await settleWindow();
  }
}

export function layAppState(
  patch: (now: AppStateSnapshot) => Partial<AppStateSnapshot>,
): Promise<void> {
  return readAppState().then((now) => {
    act(() => writeAppState({ ...now, ...patch(now), version: now.version + 1 }));
  });
}

export async function drawAppWindow(): Promise<(address: string) => Promise<void>> {
  fakeAppBridge({
    ...fakeAppBridgeCalls(),
    onShowLink: () => () => undefined,
    onChime: () => () => undefined,
    notifyReady: () => () => undefined,
    onVoiceCallPress: () => () => undefined,
  });

  fakeAppPlatform({ ...QUIET_PANEL, ...DESKTOP_LINKS, applySessionReplay: () => undefined });
  const router = windowRouter(createMemoryHistory({ initialEntries: ["/app"] }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(router.drawn())));
  await settleWindow();

  return async (address: string) => {
    act(() => router.history.push(address));
    await settleVisit(router);
  };
}

export function letAppWindowGo(): void {
  act(() => root?.unmount());
  root = undefined;
}
