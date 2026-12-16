import { describe, expect, it } from "vitest";
import { arrivalValue, firstArrival } from "./arrival-model.js";

const EMPTY = 0;

function animatedSteps(values: readonly number[]): readonly boolean[] {
  let first: number | undefined;

  const drawn = values.map((value) => {
    first = firstArrival(first, value, EMPTY);

    return arrivalValue(value, EMPTY, first);
  });

  return drawn.slice(1).map((value, index) => value !== drawn[index]);
}

describe("first arrival", () => {
  it("holds still while an empty list takes its first fill", () => {
    expect(animatedSteps([EMPTY, 5])).toEqual([false]);
  });

  it("moves for every change after the first fill", () => {
    expect(animatedSteps([EMPTY, 5, 6, 5, EMPTY, 7])).toEqual([false, true, true, true, true]);
  });

  it("moves for changes after a list that opens already filled", () => {
    expect(animatedSteps([5, 6])).toEqual([true]);
  });
});
