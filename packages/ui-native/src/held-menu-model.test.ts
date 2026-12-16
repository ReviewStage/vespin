import { describe, expect, it } from "vitest";
import { heldMenuFrame } from "./held-menu-model.js";
import { RADIUS, SPACE } from "./tokens/space.js";

describe("heldMenuFrame", () => {
  it("keeps zero reach and corner without a ground", () => {
    expect(heldMenuFrame(undefined, true)).toEqual({ across: 0, down: 0, corner: 0 });
    expect(heldMenuFrame(undefined, false)).toEqual({ across: 0, down: 0, corner: 0 });
  });

  it("rounds and pads a single-ground message card", () => {
    expect(heldMenuFrame(["#ffffff"], true)).toEqual({
      across: SPACE.S2,
      down: SPACE.S1,
      corner: RADIUS.L,
    });
  });

  it("narrows horizontal reach for a washed ground", () => {
    expect(heldMenuFrame(["#ffffff", "#ff000010"], true)).toEqual({
      across: SPACE.S1,
      down: SPACE.S1,
      corner: RADIUS.L,
    });
  });

  it("keeps rounding without reach when reaches is false", () => {
    expect(heldMenuFrame(["#ffffff"], false)).toEqual({
      across: 0,
      down: 0,
      corner: RADIUS.L,
    });
  });
});
