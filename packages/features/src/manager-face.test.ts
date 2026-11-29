// manager-face.test.ts -- two faces are one only where their character, color, emoji, and glyph all are; a pick wears one emoji or one glyph.

import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { type ManagerFace, managerFacePickSchema, sameManagerFace } from "./manager-face.js";

const CAT: ManagerFace = { character: "cat", color: "blue" };

describe("sameManagerFace", () => {
  // Note that the regression this catches is a pick that changes the emoji alone being taken for no change, and dropped.
  it.each([
    { case: "the same face", one: CAT, other: { ...CAT }, same: true },
    { case: "an emoji put on", one: CAT, other: { ...CAT, emoji: "🦊" }, same: false },
    {
      case: "the emoji alone changed",
      one: { ...CAT, emoji: "🦊" },
      other: { ...CAT, emoji: "🚀" },
      same: false,
    },
    {
      case: "the glyph alone changed",
      one: { ...CAT, glyph: "rocket" },
      other: { ...CAT, glyph: "star" },
      same: false,
    },
    { case: "another color", one: CAT, other: { ...CAT, color: "red" }, same: false },
    { case: "none standing", one: undefined, other: CAT, same: false },
  ] satisfies readonly {
    case: string;
    one: ManagerFace | undefined;
    other: ManagerFace;
    same: boolean;
  }[])("$case", ({ one, other, same }) => {
    expect(sameManagerFace(one, other)).toBe(same);
  });
});

describe("managerFacePickSchema", () => {
  // Note that the regression this catches is a pick naming both being stored, leaving each client to choose which to draw.
  it.each([
    { case: "a glyph", face: { ...CAT, glyph: "book-open" }, taken: true },
    { case: "an emoji and a glyph", face: { ...CAT, emoji: "🦊", glyph: "rocket" }, taken: false },
    { case: "a glyph not spelled as Lucide's", face: { ...CAT, glyph: "Rocket" }, taken: false },
  ])("$case", ({ face, taken }) => {
    expect(Schema.is(managerFacePickSchema)(face)).toBe(taken);
  });
});
