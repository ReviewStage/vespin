import { expect, test } from "vitest";
import { GLYPH } from "./glyph.js";
import { glyphBox, glyphRoom } from "./glyph-box-model.js";

test("a glyph's box is larger than its font size by what its image stands past it", () => {
  expect(glyphBox(GLYPH.FAILED, 100)).toBeCloseTo(117);
  expect(glyphBox(GLYPH.CONTINUE, 100)).toBeCloseTo(117);
  expect(glyphBox(GLYPH.CHECK, 100)).toBeCloseTo(105);
  expect(glyphBox(GLYPH.COPY, 100)).toBeCloseTo(141);
  expect(glyphBox(GLYPH.LINK, 100)).toBeCloseTo(126);
  expect(glyphBox(GLYPH.SHARE, 100)).toBeCloseTo(135);
  expect(glyphBox(GLYPH.SETTINGS, 100)).toBeCloseTo(130);
  expect(glyphBox(GLYPH.SEARCH, 100)).toBeCloseTo(118);
  expect(glyphBox(GLYPH.ADD, 100)).toBeCloseTo(106);
  expect(glyphBox(GLYPH.MORE, 100)).toBe(100);
});

test("a catalog glyph takes the width SwiftUI gives it, narrower than the box it is drawn in", () => {
  expect(glyphRoom(GLYPH.CHECK, 100)).toBeCloseTo(105);
  expect(glyphRoom(GLYPH.COPY, 100)).toBeCloseTo(141);
});
