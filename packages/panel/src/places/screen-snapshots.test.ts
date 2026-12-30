// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AppPlatform } from "../app-platform.js";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { ROUTED_PLACE } from "./routed-places.js";
import {
  forgetScreenSnapshots,
  useScreenSnapshot,
  useScreenSnapshots,
} from "./screen-snapshots.js";
import { routedPlace } from "./window-steps.js";

const HOME = routedPlace("/acme/home");

const captureScreen = () => Promise.resolve({ jpeg: "home", capturedAt: 0 });

type Snapshots = Parameters<typeof useScreenSnapshots>[0];

let root: Root;

let pane: HTMLElement;

function AppWindow(props: Pick<Snapshots, "routed" | "reachable">): null {
  useScreenSnapshots({ place: HOME, ...props });

  return null;
}

function Card(): string {
  return useScreenSnapshot(HOME) ?? "no picture";
}

const draw = (reachable: Snapshots["reachable"], routed: Snapshots["routed"] = ROUTED_PLACE.HOME) =>
  act(async () => root.render(createElement(AppWindow, { reachable, routed })));

const cardShows = () => {
  const card = document.createElement("div");
  const cardRoot = createRoot(card);
  act(() => cardRoot.render(createElement(Card)));
  const shown = card.textContent;
  act(() => cardRoot.unmount());

  return shown;
};

const leavePane = () =>
  act(async () => {
    pane.dispatchEvent(new Event("pointerout", { bubbles: true }));
  });

beforeEach(() => {
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(0));

    return 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 900, 700),
  );
  pane = document.body.appendChild(document.createElement("main"));
  pane.className = "desktop-main";
  root = createRoot(pane);
});

afterEach(() => {
  act(() => root.unmount());
  forgetScreenSnapshots();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("drawing the window again checks no kept picture, and a screen out of reach still shows none", async () => {
  fakeAppPlatform({ captureScreen });
  await draw(() => true);
  await leavePane();
  expect(cardShows()).toBe("data:image/jpeg;base64,home");

  const reachable = vi.fn(() => false);
  await draw(reachable);
  await draw(reachable);
  expect(reachable).not.toHaveBeenCalled();
  expect(cardShows()).toBe("no picture");
});

test.each<[string, Partial<AppPlatform>, Snapshots["routed"]]>([
  ["a window that cannot capture", {}, ROUTED_PLACE.HOME],
  ["Settings", { captureScreen }, ROUTED_PLACE.SETTINGS],
])("%s reads nothing from the page as the pointer moves", async (_, platform, routed) => {
  fakeAppPlatform(platform);
  await draw(() => true, routed);
  const reads = vi.spyOn(document, "querySelector");
  await leavePane();
  expect(reads).not.toHaveBeenCalled();
});
