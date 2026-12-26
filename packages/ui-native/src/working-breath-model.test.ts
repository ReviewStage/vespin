import { describe, expect, it } from "vitest";
import { MARK_SIZE } from "./tokens/space.js";
import { BREATH, BREATH_CELLS, breathInk, breathStep } from "./working-breath-model.js";

describe("the working mark's breath", () => {
  it("runs from its rest ink to full ink and back", () => {
    expect(breathInk(0, 0, 0)).toBeCloseTo(BREATH.REST_INK);
    expect(breathInk(BREATH.FRAMES / 2, 0, 0)).toBeCloseTo(1);
    expect(breathInk(BREATH.FRAMES, 0, 0)).toBeCloseTo(BREATH.REST_INK);
  });

  it("reaches each cell later the further it stands from the top corner", () => {
    expect(breathInk(BREATH.FRAMES / 2 + 4 * BREATH.LAG, 2, 2)).toBeCloseTo(1);
  });

  it("ends every cell's loop on the ink it started with", () => {
    for (const { inks } of BREATH_CELLS) expect(inks.at(-1)).toBeCloseTo(inks[0] ?? 0);
  });

  it("centers its cells in the mark", () => {
    const first = BREATH_CELLS[0];
    const last = BREATH_CELLS.at(-1);

    expect(first?.left).toBe(MARK_SIZE.WORKING.SIDE - (last?.left ?? 0) - MARK_SIZE.WORKING.CELL);
    expect(first?.top).toBe(first?.left);
  });

  it("holds each frame rather than gliding between them", () => {
    expect(breathStep(0.99 / BREATH.FRAMES)).toBe(0);
    expect(breathStep(1)).toBe(1);
  });
});
