import { describe, expect, it } from "vitest";
import { callDockHeight } from "./call-dock-model.js";
import { PRESS_SIZE } from "./tokens/space.js";

describe("callDockHeight", () => {
  it("is taller in the composer's seat than floating, at every text size", () => {
    for (const scale of [0.8, 1, 1.35, 2, 3.1])
      expect(callDockHeight(true, scale)).toBeGreaterThan(callDockHeight(false, scale));
  });

  it("holds a whole press at the smallest text size", () => {
    expect(callDockHeight(false, 0.8)).toBeGreaterThanOrEqual(PRESS_SIZE);
  });

  it("grows with the text past the size its marks stop at", () => {
    expect(callDockHeight(false, 3.1)).toBeGreaterThan(callDockHeight(false, 2));
    expect(callDockHeight(true, 3.1)).toBeGreaterThan(callDockHeight(true, 2));
  });
});
