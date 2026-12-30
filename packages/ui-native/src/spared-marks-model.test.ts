import { describe, expect, it } from "vitest";
import { sparedFit, sparedShows } from "./spared-marks-model.js";

const GAPS = { beforeEnd: 20, withinEnd: 6, bare: 10, endInset: 0 };

const KEPT = { width: 10, drops: 0, end: true };
const BADGE = { width: 50, drops: 1, end: false };
const PULL_REQUEST = { width: 16, drops: 2, end: true };
const AGENTS = { width: 16, drops: 3, end: true };

const MARKS = [BADGE, KEPT, PULL_REQUEST, AGENTS];

const shownIn = (room: number) => {
  const { dropped } = sparedFit(MARKS, GAPS, room);

  return MARKS.filter(({ drops }) => sparedShows(drops, dropped));
};

describe("sparedFit", () => {
  it("shows every mark where they all fit, to the point", () => {
    expect(shownIn(124)).toEqual(MARKS);
    expect(shownIn(123)).toEqual([KEPT, PULL_REQUEST, AGENTS]);
  });

  it("drops one rank after another as the room narrows, and never a mark that must stand", () => {
    expect(shownIn(74)).toEqual([KEPT, PULL_REQUEST, AGENTS]);
    expect(shownIn(73)).toEqual([KEPT, AGENTS]);
    expect(shownIn(51)).toEqual([KEPT]);
    expect(shownIn(0)).toEqual([KEPT]);
  });

  it("asks for no less than the marks that must stand", () => {
    expect(sparedFit(MARKS, GAPS, 500).least).toBe(30);
    expect(sparedFit([], GAPS, 0).least).toBe(GAPS.bare);
  });
});
