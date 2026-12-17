import { describe, expect, test } from "vitest";
import { rowsDrawn } from "./new-above-model.js";

describe("rowsDrawn", () => {
  test("draws a row that lands mid-scroll only once the list is idle or released", () => {
    const before = ["b", "c"];
    const landed = ["a", "b", "c"];
    const narrowed = ["c"];

    const steps = [
      { latest: before, moving: true, released: false },
      { latest: landed, moving: true, released: false },
      { latest: landed, moving: false, released: false },
      { latest: before, moving: true, released: false },
      { latest: narrowed, moving: true, released: true },
    ];

    const drawn: (readonly string[])[] = [];

    steps.reduce<readonly string[]>((was, now) => {
      const next = rowsDrawn({ drawn: was, ...now });
      drawn.push(next);

      return next;
    }, before);

    expect(drawn).toEqual([before, before, landed, landed, narrowed]);
  });
});
