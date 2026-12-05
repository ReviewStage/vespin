import { expect, test } from "vitest";
import { sameFields } from "./kept-draws.js";

test("two maps with different entries are not the same fields", () => {
  const before = new Map([["task", "Old name"]]);
  const after = new Map([["task", "New name"]]);

  expect(sameFields(before, after)).toBe(false);
});
