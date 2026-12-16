import { describe, expect, it } from "vitest";
import {
  type MediaCommentRegion,
  mediaFrameInSurface,
  normalizeDragRegion,
  regionBoxShown,
} from "./media-comment-surface.js";

describe("normalizeDragRegion", () => {
  const content = { left: 100, top: 50, width: 400, height: 200 };

  it("produces a zero-area point pin when pointer moves less than drag threshold", () => {
    const region = normalizeDragRegion(content, 200, 100, 202, 101);

    expect(region).toEqual({ x: 0.255, y: 0.255, width: 0, height: 0 });
  });

  it("normalizes a forward drag into unit coordinates", () => {
    const region = normalizeDragRegion(content, 140, 70, 300, 150);

    expect(region).toEqual({ x: 0.1, y: 0.1, width: 0.4, height: 0.4 });
  });

  it("normalizes a reverse drag (bottom-right to top-left) and clamps to image bounds", () => {
    const region = normalizeDragRegion(content, 550, 300, 50, 0);

    expect(region).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});

describe("mediaFrameInSurface", () => {
  it("places the media in the surface's own coordinates while an ancestor scales it", () => {
    const frame = mediaFrameInSurface(
      { left: 148, top: 96, width: 288, height: 162 },
      { left: 40, top: 24, width: 1080, height: 720 },
      { width: 1200, height: 800 },
    );

    expect(frame).toEqual({ left: 120, top: 80, width: 320, height: 180 });
  });
});

describe("regionBoxShown", () => {
  const thread = (open: boolean, pointed: boolean): MediaCommentRegion => ({
    id: "thread",
    region: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 },
    open,
    pointed,
    label: "Open thread",
    pin: null,
  });

  it("draws a closed thread's box only while its pin or row is pointed", () => {
    expect(regionBoxShown(thread(false, false), false)).toBe(false);
    expect(regionBoxShown(thread(false, true), false)).toBe(true);
  });

  it("keeps an open thread's box drawn", () => {
    expect(regionBoxShown(thread(true, false), false)).toBe(true);
  });

  it("draws every box when all regions are shown", () => {
    expect(regionBoxShown(thread(false, false), true)).toBe(true);
  });

  it("never draws a box for a point comment", () => {
    expect(
      regionBoxShown(
        { ...thread(true, true), region: { x: 0.5, y: 0.5, width: 0, height: 0 } },
        true,
      ),
    ).toBe(false);
  });
});
