import { describe, expect, it } from "vitest";
import {
  ANCHOR_REACH,
  dockedInset,
  dockPinsEnd,
  nextIntent,
  offsetShowing,
  openedIntent,
  rowBelowView,
  rowInView,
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

function letGo(intent: ScrollIntent, fromEnd: number, coasting: boolean): ScrollIntent {
  return nextIntent(intent, { kind: SCROLL_EVENT.READER_LET_GO, fromEnd, coasting });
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

  it("leaves a reader who drags away after a send alone, though a jump to the end settles under them", () => {
    const sent = nextIntent(openedIntent(true), { kind: SCROLL_EVENT.TO_LATEST });
    const dragged = settledAt(nextIntent(sent, { kind: SCROLL_EVENT.READER_DRAGGED }), 0);
    expect(dragged.kind).not.toBe(SCROLL_INTENT.FOLLOW_END);

    const coasting = letGo(dragged, 0, true);
    expect(coasting).toEqual({ kind: SCROLL_INTENT.FREE });
    expect(settledAt(coasting, FAR)).toEqual({ kind: SCROLL_INTENT.FREE });
  });

  it("follows again once the reader comes to rest at the end", () => {
    const dragged = nextIntent(heldRow, { kind: SCROLL_EVENT.READER_DRAGGED });
    expect(letGo(dragged, ANCHOR_REACH, false)).toEqual({ kind: SCROLL_INTENT.FREE });
    expect(letGo(dragged, ANCHOR_REACH - 1, false)).toEqual({ kind: SCROLL_INTENT.FOLLOW_END });
    expect(settledAt(letGo(dragged, FAR, true), 0)).toEqual({ kind: SCROLL_INTENT.FOLLOW_END });
  });
});

describe("whether a transcript's row stands in view", () => {
  const view = { height: 800, foot: 100 };

  it("reads a transcript that follows its end from that end, before any scroll is reported", () => {
    const newest = { bottom: 2_000, end: 2_000 };

    expect(rowInView(newest, view, undefined, 120)).toBe(true);
    expect(rowInView(newest, view, 0, 120)).toBe(false);
    expect(rowInView({ bottom: 900, end: 2_000 }, view, undefined, 120)).toBe(false);
  });
});

describe("who pins the end as a followed transcript's content changes height", () => {
  const view = { height: 800, fromEnd: 0 };

  it("leaves growth at the end to the dock", () => {
    expect(dockPinsEnd({ was: 2000, now: 2040 }, view)).toBe(true);
  });

  it.each([
    ["shrinks", { was: 2040, now: 2000 }, view],
    ["grows past the window from under it", { was: 700, now: 900 }, view],
    [
      "grows while the view still stands far from its end",
      { was: 2000, now: 2040 },
      { ...view, fromEnd: FAR },
    ],
  ])("leaves it to the transcript as content %s", (_, content, seen) => {
    expect(dockPinsEnd(content, seen)).toBe(false);
  });
});

describe("a field typed in inside a thread", () => {
  it("ends its hold on the end, unless the reader has moved on since", () => {
    const ended = { kind: SCROLL_EVENT.HOLD_ENDED, key: "call" } as const;
    expect(nextIntent(heldRow, ended)).toEqual({ kind: SCROLL_INTENT.FOLLOW_END });

    const left = letGo(nextIntent(heldRow, { kind: SCROLL_EVENT.READER_DRAGGED }), FAR, false);
    expect(nextIntent(left, ended)).toEqual({ kind: SCROLL_INTENT.FREE });
  });

  it("moves only as far as shows the field between the bar and the keyboard", () => {
    const view = { top: 116, bottom: 466 };

    expect(offsetShowing({ top: 330, bottom: 360 }, view, 50, 8)).toBeUndefined();
    expect(offsetShowing({ top: 720, bottom: 750 }, view, 50, 8)).toBe(342);
    expect(offsetShowing({ top: 20, bottom: 50 }, view, 300, 8)).toBe(196);
    expect(offsetShowing({ top: 200, bottom: 900 }, view, 50, 8)).toBe(126);
    expect(offsetShowing({ top: 20, bottom: 50 }, view, 40, 8)).toBe(0);
    expect(offsetShowing({ top: 20, bottom: 50 }, view, 40, 8, -116)).toBe(-64);
  });
});

it("keeps the composer's room when the bar's height changes", () => {
  const foot = { dock: 72, safeArea: 34 };

  expect(dockedInset(56, { ...foot, keyboard: 0 })).toEqual({ top: 56, bottom: 106 });
  expect(dockedInset(70, { ...foot, keyboard: 0 })).toEqual({ top: 70, bottom: 106 });
  expect(dockedInset(70, { ...foot, keyboard: 336 })).toEqual({ top: 70, bottom: 408 });
});

it("counts a row as below the view once it starts past the composer", () => {
  const view = { height: 874, foot: 93 };

  expect(rowBelowView({ top: 1_000 }, view, 219)).toBe(true);
  expect(rowBelowView({ top: 1_000 }, view, 220)).toBe(false);
});
