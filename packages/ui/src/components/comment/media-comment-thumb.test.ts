// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { MediaCommentThumb, mediaRegionThumbLayout } from "./media-comment-thumb.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function draw(element: React.ReactElement): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));

  return container;
}

describe("mediaRegionThumbLayout", () => {
  it("crops a box region to its exact aspect ratio without distorting the image", () => {
    const layout = mediaRegionThumbLayout(
      { width: 1600, height: 1000 },
      { x: 0.2, y: 0.3, width: 0.5, height: 0.4 },
    );

    expect(layout.frameWidth).toBe(176);
    expect(layout.frameHeight).toBe(88);
    expect(layout.imageWidth / layout.imageHeight).toBeCloseTo(1.6, 5);
    expect(layout.imageLeft).toBeCloseTo(-0.2 * layout.imageWidth, 3);
    expect(layout.imageTop).toBeCloseTo(-0.3 * layout.imageHeight, 3);
    expect(layout.point).toBeUndefined();
  });

  it("clamps extreme wide and tall regions while keeping the image covering the frame", () => {
    const wide = mediaRegionThumbLayout(
      { width: 1600, height: 1000 },
      { x: 0.05, y: 0.5, width: 0.9, height: 0.05 },
    );

    expect(wide.frameWidth).toBe(224);
    expect(wide.frameHeight).toBe(36);
    expect(wide.imageWidth).toBeGreaterThanOrEqual(wide.frameWidth);
    expect(wide.imageHeight).toBeGreaterThanOrEqual(wide.frameHeight);
    expect(wide.imageLeft).toBeLessThanOrEqual(0);
    expect(wide.imageLeft + wide.imageWidth).toBeGreaterThanOrEqual(wide.frameWidth - 0.01);

    const tall = mediaRegionThumbLayout(
      { width: 1000, height: 1600 },
      { x: 0.4, y: 0.1, width: 0.05, height: 0.8 },
    );

    expect(tall.frameWidth).toBe(44);
    expect(tall.frameHeight).toBe(88);
    expect(tall.imageWidth).toBeGreaterThanOrEqual(tall.frameWidth);
    expect(tall.imageHeight).toBeGreaterThanOrEqual(tall.frameHeight);
  });

  it("crops horizontal and vertical straight-line selections without turning them into pins", () => {
    const horizontal = mediaRegionThumbLayout(
      { width: 1600, height: 1000 },
      { x: 0.1, y: 0.5, width: 0.6, height: 0 },
    );

    expect(horizontal.point).toBeUndefined();
    expect(horizontal.frameWidth).toBe(224);
    expect(horizontal.frameHeight).toBe(36);
    expect(horizontal.imageWidth).toBeGreaterThanOrEqual(horizontal.frameWidth);

    const vertical = mediaRegionThumbLayout(
      { width: 1600, height: 1000 },
      { x: 0.4, y: 0.1, width: 0, height: 0.6 },
    );

    expect(vertical.point).toBeUndefined();
    expect(vertical.frameWidth).toBe(44);
    expect(vertical.frameHeight).toBe(88);
    expect(vertical.imageHeight).toBeGreaterThanOrEqual(vertical.frameHeight);
  });

  it("shows the whole thumbnail with a point marker for pin comments", () => {
    const layout = mediaRegionThumbLayout(
      { width: 1600, height: 1000 },
      { x: 0.25, y: 0.5, width: 0, height: 0 },
    );

    expect(layout.frameWidth).toBe(141);
    expect(layout.frameHeight).toBe(88);
    expect(layout.point).toBeDefined();
    expect(layout.point?.left).toBeCloseTo(layout.imageLeft + 0.25 * layout.imageWidth, 3);
    expect(layout.point?.top).toBeCloseTo(layout.imageTop + 0.5 * layout.imageHeight, 3);
  });

  it("shows the whole thumbnail without a point marker when region is omitted", () => {
    const layout = mediaRegionThumbLayout({ width: 1600, height: 1000 }, undefined);

    expect(layout.frameWidth).toBe(141);
    expect(layout.frameHeight).toBe(88);
    expect(layout.point).toBeUndefined();
  });
});

describe("MediaCommentThumb", () => {
  it("masks the thumbnail from session replay and invokes onShow when pressed", () => {
    const onShow = vi.fn();

    const container = draw(
      createElement(MediaCommentThumb, {
        src: "data:image/png;base64,iVBORw0KGgo=",
        region: { x: 0.1, y: 0.2, width: 0.5, height: 0.4 },
        show: { label: "Show on image", onShow },
      }),
    );

    const button = container.querySelector("button");
    const img = container.querySelector("img");
    expect(button).not.toBeNull();
    expect(img).not.toBeNull();
    expect(button?.getAttribute("aria-label")).toBe("Show on image");
    expect(img?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();

    act(() => button?.click());
    expect(onShow).toHaveBeenCalledTimes(1);
  });

  it("renders a point pin indicator for zero-area regions", () => {
    const container = draw(
      createElement(MediaCommentThumb, {
        src: "data:image/png;base64,iVBORw0KGgo=",
        region: { x: 0.4, y: 0.6, width: 0, height: 0 },
      }),
    );

    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector(".ui-media-comment-thumb-point")).not.toBeNull();
  });
});
