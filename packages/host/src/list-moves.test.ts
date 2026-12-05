import { describe, expect, it } from "vitest";
import { keyedListLog, movesBetween } from "./list-moves.js";

interface Row {
  readonly id: string;
  readonly v: number;
}

const row = (id: string, v = 0): Row => ({ id, v });

describe("keyedListLog", () => {
  it("logs every key whose row changed, left, or arrived, and only those", () => {
    const logged = keyedListLog<Row>((each) => each.id);
    const [a, b, c, d] = [row("a"), row("b"), row("c"), row("d")];
    const first = logged([a, b, c, d]);

    const b2 = row("b", 1);
    const replaced = logged([a, b2, c, d]);
    expect(movesBetween(first, replaced)).toEqual({
      moves: [{ was: b, now: b2 }],
      reordered: false,
    });

    const e = row("e");
    const shifted = logged([a, c, d, e]);
    expect(movesBetween(replaced, shifted)).toEqual({
      moves: [
        { was: undefined, now: e },
        { was: b2, now: undefined },
      ],
      reordered: true,
    });

    const c2 = row("c", 1);
    const swapped = logged([a, d, c2, e]);
    expect(movesBetween(shifted, swapped)).toEqual({
      moves: [{ was: c, now: c2 }],
      reordered: true,
    });

    const shortened = logged([a, d]);
    expect(movesBetween(swapped, shortened)).toEqual({
      moves: [
        { was: c2, now: undefined },
        { was: e, now: undefined },
      ],
      reordered: true,
    });

    expect(logged([a, d])).toBe(shortened);
  });
});
