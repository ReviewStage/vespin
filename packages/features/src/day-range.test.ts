import { expect, test } from "vitest";
import { cappedRange } from "./day-range.js";

test("a range longer than its most days keeps its last day and starts later", () => {
  expect(cappedRange({ from: "2026-11-12", to: "2026-12-05" }, 10)).toEqual({
    from: "2026-11-26",
    to: "2026-12-05",
  });
});
