// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { SidebarCard } from "./sidebar-card.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const CLIP = { src: "/cards/clip.webm", poster: "/cards/clip.png" } as const;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  document.body.style.removeProperty("--ui-duration-fast");
  vi.restoreAllMocks();
});

function drawCard(shown: boolean): HTMLElement {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      createElement(SidebarCard, {
        shown,
        label: "Tip",
        title: "Open the palette",
        line: "Jump to any task or agent from one box.",
        clip: CLIP,
        onDismiss: () => undefined,
      }),
    ),
  );

  return host;
}

test("with motion held, the poster draws as an image and no video does", () => {
  document.body.style.setProperty("--ui-duration-fast", "0ms");

  const host = drawCard(true);

  expect(host.querySelector("img")?.getAttribute("src")).toBe(CLIP.poster);
  expect(host.querySelector("video")).toBeNull();
});

test("a card that is not shown never sets a video's source", () => {
  const host = drawCard(false);

  expect(host.querySelector("video[src]")).toBeNull();
});

test("a shown card waits for the page to be visible before it sets the clip's source", () => {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");

  const host = drawCard(true);

  expect(host.querySelector("video")?.hasAttribute("src")).toBe(false);

  visibility.mockReturnValue("visible");
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

  expect(host.querySelector("video")?.getAttribute("src")).toBe(CLIP.src);
});

test("collapses the clip area cleanly when the poster fails to load", () => {
  document.body.style.setProperty("--ui-duration-fast", "0ms");

  const host = drawCard(true);
  const poster = host.querySelector("img");

  expect(poster).not.toBeNull();
  act(() => {
    poster?.dispatchEvent(new Event("error"));
  });

  expect(host.querySelector(".ui-sidebar-card-clip")).toBeNull();
});

test("collapses the clip area cleanly when the video fails to load", () => {
  const host = drawCard(true);
  const video = host.querySelector("video");

  expect(video).not.toBeNull();
  act(() => {
    video?.dispatchEvent(new Event("error"));
  });

  expect(host.querySelector(".ui-sidebar-card-clip")).toBeNull();
});
