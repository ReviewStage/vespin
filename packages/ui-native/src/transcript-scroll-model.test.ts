import { describe, expect, it } from "vitest";
import {
  ANCHOR_REACH,
  nextIntent,
  openedIntent,
  SCROLL_EVENT,
  SCROLL_INTENT,
  type ScrollIntent,
} from "./transcript-scroll-model.js";

const FAR = ANCHOR_REACH * 10;

const heldRow = nextIntent(openedIntent(true), {
  kind: SCROLL_EVENT.ROW_HELD,
  key: "call",
  at: 120,
});

function revealed(beforeNewest: boolean, wholeAtEnd = false): ScrollIntent {
  return nextIntent(openedIntent(false), {
    kind: SCROLL_EVENT.ROW_REVEALED,
    key: "said",
    beforeNewest,
    wholeAtEnd,
  });
}

function settledAt(intent: ScrollIntent, fromEnd: number): ScrollIntent {
  return nextIntent(intent, { kind: SCROLL_EVENT.SETTLED, fromEnd });
}

describe("what a transcript's scroll is for", () => {
  it("follows the end after the reader's own send, whatever it held before", () => {
    for (const before of [heldRow, revealed(true), openedIntent(false)]) {
      expect(nextIntent(before, { kind: SCROLL_EVENT.TO_LATEST })).toEqual({
        kind: SCROLL_INTENT.FOLLOW_END,
      });
    }
  });

  it("forgets a revealed row that already stands whole at the end", () => {
    const atEnd = revealed(false, true);
    expect(atEnd).toEqual({ kind: SCROLL_INTENT.FOLLOW_END });
    expect(settledAt(atEnd, FAR)).toEqual({ kind: SCROLL_INTENT.FREE });
  });

  it("follows the end from a reveal's settle only where the row is the newest", () => {
    expect(settledAt(revealed(false), 0)).toEqual({ kind: SCROLL_INTENT.FOLLOW_END });
    expect(settledAt(revealed(false), FAR)).toEqual(revealed(false));
    expect(settledAt(revealed(true), 0)).toEqual(revealed(true));
  });

  it("holds a row through a settle at the end, until the row is gone", () => {
    expect(settledAt(heldRow, 0)).toEqual(heldRow);

    const stands = nextIntent(heldRow, { kind: SCROLL_EVENT.ROWS_CHANGED, keys: ["call", "new"] });
    expect(stands).toEqual(heldRow);

    const gone = nextIntent(heldRow, { kind: SCROLL_EVENT.ROWS_CHANGED, keys: ["new"] });
    expect(gone).toEqual({ kind: SCROLL_INTENT.FREE });
    expect(settledAt(gone, 0)).toEqual({ kind: SCROLL_INTENT.FOLLOW_END });
  });

  it("leaves the reader alone while they scroll, and follows again once they settle at the end", () => {
    const scrolled = nextIntent(heldRow, { kind: SCROLL_EVENT.READER_SCROLLED });
    expect(scrolled).toEqual({ kind: SCROLL_INTENT.FREE });
    expect(settledAt(scrolled, ANCHOR_REACH)).toEqual({ kind: SCROLL_INTENT.FREE });
    expect(settledAt(scrolled, ANCHOR_REACH - 1)).toEqual({ kind: SCROLL_INTENT.FOLLOW_END });
  });
});
