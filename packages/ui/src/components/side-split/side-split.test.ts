import { describe, expect, test } from "vitest";
import { sideSplitDrawn } from "./side-split.js";

const BOUNDS = { MIN: 280, DEFAULT: 400, DEFAULT_SHARE: 0.4, DEFAULT_MAX: 720 } as const;

const MAIN_MIN = 400;

function drawn(room: number, width?: number): number {
  return sideSplitDrawn({ room, width, bounds: BOUNDS, mainMin: MAIN_MIN });
}

describe("sideSplitDrawn", () => {
  test("an undragged pane takes its share of the room", () => {
    expect(drawn(1200)).toBe(480);
    expect(drawn(1500)).toBe(600);
  });

  test("an undragged pane stays at its default on a normal window", () => {
    expect(drawn(900)).toBe(400);
  });

  test("an undragged pane stops at its reading width on a wide window", () => {
    expect(drawn(2400)).toBe(720);
  });

  test("an undragged pane leaves the main column its least width on a narrow window", () => {
    expect(drawn(740)).toBe(340);
    expect(drawn(600)).toBe(280);
  });

  test("a dragged width stands as the window grows", () => {
    expect(drawn(1200, 520)).toBe(520);
    expect(drawn(2400, 520)).toBe(520);
  });

  test("a dragged width is drawn within the room without being forgotten", () => {
    expect(drawn(800, 600)).toBe(400);
    expect(drawn(1400, 600)).toBe(600);
  });

  test("an unmeasured split draws the default or the dragged width", () => {
    expect(drawn(0)).toBe(400);
    expect(drawn(0, 520)).toBe(520);
  });

  test("a split without a share keeps its fixed default", () => {
    expect(
      sideSplitDrawn({
        room: 2400,
        width: undefined,
        bounds: { MIN: 160, DEFAULT: 200 },
        mainMin: 200,
      }),
    ).toBe(200);
  });
});
