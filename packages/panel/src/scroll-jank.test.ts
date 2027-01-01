// @vitest-environment jsdom

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { observeScrollJank, SCROLL_SURFACE } from "./scroll-jank.js";

const FRAME_MS = 1_000 / 60;

let frames = new Map<number, FrameRequestCallback>();
let asked = 0;
let at = 0;
let stop = (): void => undefined;

beforeEach(() => {
  frames = new Map();
  at = 1_000;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    asked += 1;
    frames.set(asked, callback);

    return asked;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
});

afterEach(() => {
  stop();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function observed() {
  const distribution = vi.fn();
  stop = observeScrollJank({ platform: "web", distribution });

  return distribution;
}

function scroller(surface: string): HTMLElement {
  const box = document.createElement("div");
  box.dataset.scrollSurface = surface;
  document.body.append(box);

  return box;
}

function drawFrame(gapMs: number, ...scrolled: readonly HTMLElement[]): void {
  at += gapMs;

  for (const box of scrolled) box.dispatchEvent(new Event("scroll"));
  const due = [...frames.values()];
  frames.clear();

  for (const callback of due) callback(at);
}

function rest(): void {
  for (let drawn = 0; drawn < 12; drawn += 1) drawFrame(FRAME_MS);
}

function sent(surface: string) {
  return { unit: "ratio", attributes: { "scroll.surface": surface, platform: "web" } };
}

test("a scroll burst reports the share of frames it dropped, and no frame runs at rest", () => {
  const distribution = observed();
  const box = scroller(SCROLL_SURFACE.TRANSCRIPT);
  expect(frames.size).toBe(0);

  drawFrame(FRAME_MS, box);

  for (let drawn = 0; drawn < 15; drawn += 1) drawFrame(FRAME_MS, box);
  drawFrame(FRAME_MS * 5, box);
  expect(distribution).not.toHaveBeenCalled();
  rest();

  expect(distribution.mock.calls).toEqual([["ui.scroll.jank_ratio", 0.2, sent("transcript")]]);
  expect(frames.size).toBe(0);
});

test("the same block reads the same on a 60 Hz and a 120 Hz display", () => {
  const distribution = observed();
  const box = scroller(SCROLL_SURFACE.TRANSCRIPT);

  for (const frameMs of [FRAME_MS, FRAME_MS / 2]) {
    for (let spent = 0; spent <= 480; spent += frameMs) drawFrame(frameMs, box);
    drawFrame(FRAME_MS * 12, box);
    rest();
  }

  const [at60, at120] = distribution.mock.calls.map(([, ratio]) => ratio);
  expect(at60).toBeGreaterThan(0.2);
  expect(at120).toBeCloseTo(at60, 2);
});

test("surfaces that scroll together are each measured on their own", () => {
  const distribution = observed();
  const transcript = scroller(SCROLL_SURFACE.TRANSCRIPT);
  const sidebar = scroller(SCROLL_SURFACE.SIDEBAR);

  for (let drawn = 0; drawn < 11; drawn += 1) drawFrame(FRAME_MS, transcript, sidebar);
  drawFrame(FRAME_MS * 11, transcript);
  rest();

  expect(distribution.mock.calls).toEqual([
    ["ui.scroll.jank_ratio", 0, sent("sidebar")],
    ["ui.scroll.jank_ratio", 0.476, sent("transcript")],
  ]);
});

test("a burst too short to judge, an unnamed scroller, and a hidden window report nothing", () => {
  const distribution = observed();
  const box = scroller(SCROLL_SURFACE.TASKS_LIST);

  for (let drawn = 0; drawn < 3; drawn += 1) drawFrame(FRAME_MS, box);
  rest();

  drawFrame(FRAME_MS, scroller("a member's words"));
  expect(frames.size).toBe(0);

  for (let drawn = 0; drawn < 20; drawn += 1) drawFrame(FRAME_MS, box);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  expect(frames.size).toBe(0);
  drawFrame(60_000, box);

  expect(distribution).not.toHaveBeenCalled();
});
