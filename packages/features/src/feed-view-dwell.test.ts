/**
 * feed-view-dwell.test.ts -- an Inbox feed card read as it is viewed: once a second in view while looked at, once a stay, again after it leaves and comes back or something new happens on it.
 */

import { describe, expect, it } from "vitest";
import { feedViewDwell, standsInView } from "./feed-view-dwell.js";

/** No activity moved on any card. */
const STILL = () => 5;

describe("feedViewDwell", () => {
  it("tells a card viewed once it has stood a second in view, once a stay, and again once it left and came back", () => {
    const dwell = feedViewDwell();
    dwell.seen("a", true, 0);

    expect(dwell.viewed(999, STILL)).toEqual([]);
    expect(dwell.viewed(1_000, STILL)).toEqual(["a"]);
    // Marked unread while it stands, nothing new on it: not told again.
    expect(dwell.viewed(5_000, STILL)).toEqual([]);

    dwell.seen("a", false, 5_000);
    expect(dwell.watching()).toBe(false);
    dwell.seen("a", true, 6_000);
    expect(dwell.viewed(7_000, STILL)).toEqual(["a"]);
  });

  it("tells a card viewed again while it stands once something new happened on it", () => {
    const dwell = feedViewDwell();
    let activity = 5;
    dwell.seen("a", true, 0);
    expect(dwell.viewed(1_000, () => activity)).toEqual(["a"]);

    activity = 6;
    expect(dwell.viewed(1_200, () => activity)).toEqual(["a"]);
  });

  it("starts a card's second over as the reader looks back at the window", () => {
    const dwell = feedViewDwell();
    dwell.seen("a", true, 0);
    dwell.restart(900);

    expect(dwell.viewed(1_500, STILL)).toEqual([]);
    expect(dwell.viewed(1_900, STILL)).toEqual(["a"]);
  });
});

describe("standsInView", () => {
  it.each([
    { y: 0, height: 400, viewport: 800, inView: true },
    { y: 600, height: 400, viewport: 800, inView: true },
    { y: 601, height: 400, viewport: 800, inView: false },
    { y: -201, height: 400, viewport: 800, inView: false },
    { y: 900, height: 400, viewport: 800, inView: false },
  ])(
    "a box at $y, $height tall, stands in view of $viewport: $inView",
    ({ y, height, viewport, inView }) => {
      expect(standsInView(y, height, viewport)).toBe(inView);
    },
  );
});
