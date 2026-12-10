import type { AppStateSnapshot } from "@repo/host/app-state";
import { createMemoryHistory } from "@tanstack/react-router";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { fakeAppBridge, fakeAppBridgeCalls } from "./app-bridge.js";
import { DESKTOP_LINKS, fakeAppPlatform, QUIET_PANEL } from "./app-platform.js";
import { readAppState, settleQueries, withQueryClient, writeAppState } from "./copy-feedback.js";
import { windowRouter } from "./window-router.js";

const FLUSHES = 8;

let root: Root | undefined;

export async function settleWindow(): Promise<void> {
  for (let flush = 0; flush < FLUSHES; flush += 1) {
    await settleQueries();
    await act(async () => undefined);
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

    do await settleWindow();
    while (router.loading());
  };
}

export function letAppWindowGo(): void {
  act(() => root?.unmount());
  root = undefined;
}
