import { describe, expect, it } from "vitest";
import { LAYOUT_SIZE } from "./tokens/space.js";
import { type LandedEdges, landedEdges } from "./transcript-landed-model.js";
import { TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";

type SaidItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

const { WRITER_GAP } = LAYOUT_SIZE.MESSAGE;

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

const channel = { name: "Release manager", manager: true, userId: undefined };

function reach(edges: LandedEdges) {
  return { top: edges.top + edges.marginTop, bottom: edges.bottom + edges.marginBottom };
}

describe("the highlight on a message the transcript lands on", () => {
  it("sits evenly around a message that stands alone", () => {
    const alone = landedEdges(said({ channel }), said({ channel }), CHANNEL);

    expect(alone).toMatchObject({ top: WRITER_GAP, bottom: 0 });
    expect(alone.marginTop).toBe(alone.marginBottom);
    expect(alone.marginTop).toBeLessThan(0);
  });

  it.each([
    ["a run in a channel", said({ channel }), said({ channel, joinsAbove: true }), CHANNEL],
    ["two writers in a channel", said({ channel }), said({ channel }), CHANNEL],
    ["a run of lines", said(), said({ joinsAbove: true }), LINES],
    ["an unnamed line", said(), said({ sender: undefined }), LINES],
    ["a run of bubbles", said(), said({ joinsAbove: true }), BUBBLES],
  ])("never overlaps the next message's in %s", (_, message, below, look) => {
    const over = -reach(landedEdges(message, below, look)).bottom;
    const next = reach(landedEdges(below, undefined, look)).top;

    expect(over).toBeGreaterThan(0);
    expect(over).toBeLessThanOrEqual(next);
  });
});
