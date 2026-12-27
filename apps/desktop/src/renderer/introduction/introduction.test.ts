// @vitest-environment jsdom

import * as artwork from "@repo/ui/daybreak";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { Introduction } from "./introduction";
import * as cue from "./sound";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.removeAttribute("style");
  document.body.replaceChildren();
});

function show(reduced: boolean) {
  vi.useFakeTimers();
  document.body.style.setProperty("--ui-duration-showcase", "1000ms");
  document.body.style.setProperty("--ui-motion-pane", "linear");
  document.body.style.setProperty("--ui-duration-fast", reduced ? "1ms" : "280ms");
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const scene = { playing: true, audible: false, frame: 0 };

  vi.spyOn(artwork, "daybreakPainter").mockImplementation(() => (t) => {
    scene.frame = t;

    return true;
  });
  vi.spyOn(cue, "sound").mockImplementation(() => {
    scene.audible = true;

    return () => {
      scene.audible = false;
    };
  });

  act(() =>
    root.render(
      createElement(Introduction, {
        target: { x: 50, y: 50, size: 52, ink: "white" },
        fade: () => undefined,
        finish: () => {
          scene.playing = false;
          root.unmount();
        },
      }),
    ),
  );

  return scene;
}

test("reduced motion holds the silent mark for two seconds and goes straight to sign-in", () => {
  const scene = show(true);
  act(() => vi.advanceTimersByTime(1999));
  expect(scene.playing).toBe(true);
  expect(scene.audible).toBe(false);
  expect(scene.frame).toBeGreaterThanOrEqual(2.7);
  expect(scene.frame).toBeLessThanOrEqual(3.75);
  act(() => vi.advanceTimersByTime(1));
  expect(scene.playing).toBe(false);
});

test("the focused Skip button and Escape both end playback and silence the cue", () => {
  for (const escapePressed of [false, true]) {
    const scene = show(false);
    act(() => vi.advanceTimersByTime(200));
    expect(scene.audible).toBe(true);
    const skip = document.activeElement;
    expect(skip?.getAttribute("aria-label")).toBe("Skip introduction");
    act(() => {
      if (escapePressed) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      else if (skip instanceof HTMLButtonElement) skip.click();
    });
    expect(scene.playing).toBe(false);
    expect(scene.audible).toBe(false);
  }
});
