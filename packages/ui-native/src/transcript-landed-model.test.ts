import { describe, expect, it } from "vitest";
import { LAYOUT_SIZE } from "./tokens/space.js";
import { landedEdges } from "./transcript-landed-model.js";
import { TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";

type SaidItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

const { WRITER_GAP, RUN_GAP } = LAYOUT_SIZE.MESSAGE;

const CHANNEL = { channel: true, bubbles: false };

const LINES = { channel: false, bubbles: false };

const BUBBLES = { channel: false, bubbles: true };

function said(over: Partial<SaidItem> = {}): TranscriptItem {
  return {
    kind: TRANSCRIPT_ITEM.SAID,
    place: { message: "m1", row: "m1", member: undefined, piece: "line" },
    depth: 0,
    words: "Shipped.",
    sender: "Ada",
    received: true,
    by: undefined,
    at: undefined,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    ...over,
  };
}

describe("the highlight on a message the transcript lands on", () => {
  it("leaves out the gap the row holds above its message", () => {
    const channel = { name: "Release manager", manager: true, userId: undefined };
    const unnamed = said({ sender: undefined });

    expect(landedEdges(said({ channel }), CHANNEL)).toEqual({ top: WRITER_GAP, bottom: 0 });
    expect(landedEdges(said({ channel, joinsAbove: true }), CHANNEL).top).toBe(RUN_GAP);
    expect(landedEdges(unnamed, LINES).top).toBe(RUN_GAP);
    expect(landedEdges(unnamed, BUBBLES).top).toBe(WRITER_GAP);
  });
});
