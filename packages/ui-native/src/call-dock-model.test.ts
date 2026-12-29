import { describe, expect, it } from "vitest";
import { callDockLayout } from "./call-dock-model.js";
import { PRESS_SIZE } from "./tokens/space.js";

const SMALLEST = { fontScale: 0.8, markScale: 1 };

const LARGEST = { fontScale: 3.1, markScale: 2 };

const SCALES = [
  SMALLEST,
  { fontScale: 1, markScale: 1 },
  { fontScale: 1.35, markScale: 1.35 },
  LARGEST,
];

describe("callDockLayout", () => {
  it("is taller in the composer's seat than floating, at every text size", () => {
    for (const scale of SCALES)
      expect(callDockLayout(true, scale).height).toBeGreaterThan(
        callDockLayout(false, scale).height,
      );
  });

  it("holds a whole press at the smallest text size", () => {
    expect(callDockLayout(false, SMALLEST).height).toBeGreaterThanOrEqual(PRESS_SIZE);
  });

  it("gives the face its own row above the controls at accessibility text sizes", () => {
    const { height, press, stacked, whoTop } = callDockLayout(true, LARGEST);

    expect(stacked).toBe(true);
    expect(whoTop + press + press).toBeLessThanOrEqual(height);
    expect(callDockLayout(true, { fontScale: 1, markScale: 1 }).stacked).toBe(false);
    expect(callDockLayout(false, LARGEST).stacked).toBe(false);
  });

  it("keeps the state line inside the dock, under the name when it floats", () => {
    for (const scale of SCALES) {
      const { height, name, line, lineTop } = callDockLayout(false, scale);

      expect(lineTop).toBeGreaterThanOrEqual(name);
      expect(lineTop + line).toBeLessThanOrEqual(height);
    }
  });
});
