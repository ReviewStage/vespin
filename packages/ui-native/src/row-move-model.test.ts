import { describe, expect, it } from "vitest";
import { rowDroppedAt } from "./row-move-model.js";

describe("rowDroppedAt", () => {
  it("answers the row's index once it has left its old place", () => {
    expect(rowDroppedAt(0, 3)).toBe(2);
    expect(rowDroppedAt(2, 0)).toBe(0);
    expect(rowDroppedAt(1, 1)).toBe(1);
    expect(rowDroppedAt(1, 2)).toBe(1);
  });
});
