import { describe, expect, it } from "vitest";
import { latestSeats } from "./dock-latest-model.js";

const press = () => undefined;

describe("latestSeats", () => {
  it("never gives the jump a row of its own, so the dock keeps its height as it comes and goes", () => {
    const arrow = { onPress: press, count: 0 };
    const pill = { onPress: press, count: 3 };

    expect(latestSeats(arrow, false)).toEqual({ inRow: undefined, afloat: arrow });
    expect(latestSeats(pill, false)).toEqual({ inRow: undefined, afloat: pill });
    expect(latestSeats(pill, true)).toEqual({ inRow: undefined, afloat: pill });
  });

  it("seats the arrow in a row of chips that already stands", () => {
    const arrow = { onPress: press, count: 0 };

    expect(latestSeats(arrow, true)).toEqual({ inRow: arrow, afloat: undefined });
  });
});
