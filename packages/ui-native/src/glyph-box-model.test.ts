import { expect, test } from "vitest";
import { GLYPH } from "./glyph.js";
import { glyphBox, glyphHeight, glyphRoom } from "./glyph-box-model.js";

test("a glyph's box is larger than its font size by what its image stands past it", () => {
  expect(glyphBox(GLYPH.FAILED, 100)).toBeCloseTo(117);
  expect(glyphBox(GLYPH.CONTINUE, 100)).toBeCloseTo(117);
  expect(glyphBox(GLYPH.CHECK, 100)).toBeCloseTo(105);
  expect(glyphBox(GLYPH.COPY, 100)).toBeCloseTo(141);
  expect(glyphBox(GLYPH.LINK, 100)).toBeCloseTo(126);
  expect(glyphBox(GLYPH.SHARE, 100)).toBeCloseTo(135);
  expect(glyphBox(GLYPH.MORE, 100)).toBe(100);
});

test("a catalog glyph takes the width SwiftUI gives it, narrower than the box it is drawn in", () => {
  expect(glyphRoom(GLYPH.CHECK, 100)).toBeCloseTo(105);
  expect(glyphRoom(GLYPH.COPY, 100)).toBeCloseTo(141);
});

test("a wide glyph adds no height to its row", () => {
  expect(glyphBox(GLYPH.FOLLOW, 100)).toBeCloseTo(150);
  expect(glyphHeight(GLYPH.FOLLOW, 100)).toBe(100);
  expect(glyphHeight(GLYPH.PIN, 100)).toBeCloseTo(139);
});
