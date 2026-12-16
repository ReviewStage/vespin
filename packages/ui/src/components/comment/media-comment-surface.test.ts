import { describe, expect, it } from "vitest";
import { mediaFrameInSurface, normalizeDragRegion } from "./media-comment-surface.js";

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
