import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  itemKind,
  literalsOrNullReadingUnknown,
  optionalReadingUnknown,
  strictReadSets,
} from "./lenient-read.js";

const COLOR = { RED: "red", BLUE: "blue" } as const;

const row = Schema.Struct({ color: literalsOrNullReadingUnknown(Object.values(COLOR)) });

describe("literalsOrNullReadingUnknown", () => {
  it("reads a known word as itself, and null or a word a newer writer added as null", () => {
    const read = Schema.decodeUnknownSync(row);

    expect([COLOR.RED, null, "green"].map((color) => read({ color }).color)).toEqual([
      COLOR.RED,
      null,
      null,
    ]);
  });

  it("is a tolerant read of its closed set", () => {
    expect(strictReadSets(row)).toEqual([]);
  });
});

describe("optionalReadingUnknown", () => {
  const colors = Schema.Literals(Object.values(COLOR));

  it("reads a whole list as absent past an item's unknown word, and is tolerant only where the word is marked", () => {
    const marked = Schema.Struct({
      items: optionalReadingUnknown(Schema.Array(Schema.Struct({ color: itemKind(colors) }))),
    });

    const unmarked = Schema.Struct({
      items: optionalReadingUnknown(Schema.Array(Schema.Struct({ color: colors }))),
    });

    const read = Schema.decodeUnknownSync(marked);

    expect(read({ items: [{ color: COLOR.RED }] })).toEqual({ items: [{ color: COLOR.RED }] });
    expect(read({ items: [{ color: COLOR.RED }, { color: "green" }] })).toEqual({});
    expect(strictReadSets(marked)).toEqual([]);
    expect(strictReadSets(unmarked)).toEqual([".items[].color"]);
  });

  it("does not excuse a marked word no tolerant reader holds", () => {
    expect(strictReadSets(Schema.Struct({ color: itemKind(colors) }))).toEqual([".color"]);

    const shared = Schema.suspend(() => Schema.Struct({ color: itemKind(colors) }));

    const both = Schema.Struct({
      held: optionalReadingUnknown(Schema.Array(shared)),
      bare: shared,
    });

    expect(strictReadSets(both)).toEqual([".bare.color"]);
  });
});
