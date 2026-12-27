import { describe, expect, it } from "vitest";
import { byReadingOrder, gridRows, mediaGrid, mediaRuns, tileHeard } from "./media-grid-model.js";

const items = (count: number) => Array.from({ length: count }, (_, index) => index);

describe("mediaGrid", () => {
  it("draws up to four and leaves none behind", () => {
    expect(mediaGrid(items(2))).toEqual({ tiles: [0, 1], behind: [] });
    expect(mediaGrid(items(4))).toEqual({ tiles: [0, 1, 2, 3], behind: [] });
  });

  it("draws four of any more and keeps the rest behind the fourth", () => {
    expect(mediaGrid(items(5))).toEqual({ tiles: [0, 1, 2, 3], behind: [4] });
    expect(mediaGrid(items(8)).behind).toEqual([4, 5, 6, 7]);
  });
});

describe("gridRows", () => {
  it("stands tiles two to a row, the odd one alone", () => {
    expect(gridRows(items(3))).toEqual([[0, 1], [2]]);
    expect(gridRows(items(4))).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });
});

describe("mediaRuns", () => {
  it("joins neighbors and leaves what stands alone between them", () => {
    expect(mediaRuns([1, 2, -1, -2, 3, 4], (item) => item > 0)).toEqual([
      [1, 2],
      [-1],
      [-2],
      [3, 4],
    ]);
  });
});

describe("byReadingOrder", () => {
  it("stands what is behind a tile right after it, in its own order", () => {
    const at = (x: number, y: number, behind = 0) => ({ place: { x, y }, behind });
    const next = at(0, 300);
    const [first, right, left, fourth] = [at(0, 0), at(140, 0), at(0, 140), at(140, 140)];
    const [fifth, sixth] = [at(140, 140, 1), at(140, 140, 2)];

    expect([next, sixth, fourth, fifth, left, right, first].toSorted(byReadingOrder)).toEqual([
      first,
      right,
      left,
      fourth,
      fifth,
      sixth,
      next,
    ]);
  });
});

describe("tileHeard", () => {
  it("says a caption the tile does not draw, and how many more there are", () => {
    expect(tileHeard("Send", "Step 4", 2)).toBe("Send, Step 4, 2 more");
    expect(tileHeard("Send", "Send", 0)).toBe("Send");
    expect(tileHeard("Send", "", 0)).toBe("Send");
  });
});
