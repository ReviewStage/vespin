import { TRANSCRIPT_ITEM, type TranscriptItem } from "@repo/ui-native/transcript-model";
import { describe, expect, it } from "vitest";
import { keptTranscript } from "./kept-transcript.js";

function said(row: string, words = row): TranscriptItem {
  return {
    place: { message: row, row, member: undefined, piece: "line" },
    depth: 0,
    kind: TRANSCRIPT_ITEM.SAID,
    words,
    sender: undefined,
    received: true,
    by: undefined,
    at: undefined,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
  };
}

const HELD = [said("one"), said("two"), said("three")] as const;
const [ONE, TWO, THREE] = HELD;

describe("a transcript's rows built again", () => {
  it("keeps the whole list when no row changed", () => {
    expect(keptTranscript(HELD, [said("one"), said("two"), said("three")])).toBe(HELD);
  });

  it("keeps each row by its key when others land above, between, or leave", () => {
    const paged = keptTranscript(HELD, [said("zero"), said("one"), said("two"), said("three")]);
    expect(paged.map((item) => HELD.indexOf(item))).toEqual([-1, 0, 1, 2]);

    const between = keptTranscript(HELD, [said("one"), said("new"), said("two"), said("three")]);
    expect(between.map((item) => HELD.indexOf(item))).toEqual([0, -1, 1, 2]);

    const left = keptTranscript(HELD, [said("two"), said("three")]);
    expect(left.map((item) => HELD.indexOf(item))).toEqual([1, 2]);
  });

  it("draws only the changed row again", () => {
    const kept = keptTranscript(HELD, [said("one"), said("two", "edited"), said("three")]);

    expect(kept[0]).toBe(ONE);
    expect(kept[1]).not.toBe(TWO);
    expect(kept[1]).toEqual(said("two", "edited"));
    expect(kept[2]).toBe(THREE);
  });
});
