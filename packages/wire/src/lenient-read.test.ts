import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { literalsOrNullReadingUnknown, strictReadSets } from "./lenient-read.js";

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
