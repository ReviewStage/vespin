import { describe, expect, it } from "vitest";
import { turnLeftBehind } from "./home-turn-model.js";

const PORTRAIT = { width: 430, height: 932 };

const LANDSCAPE = { width: 932, height: 430 };

const HELD = {
  insets: { top: 59, right: 0, bottom: 34, left: 0 },
  turnedCovered: false,
};

describe("turnLeftBehind", () => {
  it("finds Home still laid out for the turn before", () => {
    expect(
      turnLeftBehind({ ...HELD, frame: LANDSCAPE, window: LANDSCAPE, laidOut: PORTRAIT }),
    ).toBe(true);
    expect(turnLeftBehind({ ...HELD, frame: PORTRAIT, window: PORTRAIT, laidOut: LANDSCAPE })).toBe(
      true,
    );
  });

  it("finds a window size that missed the turn", () => {
    expect(
      turnLeftBehind({ ...HELD, frame: LANDSCAPE, window: PORTRAIT, laidOut: LANDSCAPE }),
    ).toBe(true);
  });

  it("passes over a turn that landed, bars taken off the height", () => {
    expect(
      turnLeftBehind({
        ...HELD,
        frame: LANDSCAPE,
        window: LANDSCAPE,
        laidOut: { width: 814, height: 366 },
      }),
    ).toBe(false);
  });
});
