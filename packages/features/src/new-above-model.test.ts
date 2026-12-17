import { describe, expect, test } from "vitest";
import { type DrawnRows, rowsDrawn } from "./new-above-model.js";

describe("rowsDrawn", () => {
  test("draws a row that lands mid-scroll only once the list is idle or released", () => {
    const before = ["b", "c"];
    const landed = ["a", "b", "c"];
    const narrowed = ["c"];

    const steps = [
      { latest: before, moving: true, release: 0 },
      { latest: landed, moving: true, release: 0 },
      { latest: landed, moving: false, release: 0 },
      { latest: before, moving: true, release: 0 },
      { latest: narrowed, moving: true, release: 1 },
    ];

    const start: DrawnRows<string> = { rows: before, latest: before, moving: false, release: 0 };
    const drawn: (readonly string[])[] = [];

    steps.reduce((was, now) => {
      const next = rowsDrawn(was, now);
      drawn.push(next.rows);

      return next;
    }, start);

    expect(drawn).toEqual([before, before, landed, landed, narrowed]);
  });
});
