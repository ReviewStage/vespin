import { expect, test } from "vitest";
import { standsInView } from "./feed-view-dwell.js";

test("a card over twice the viewport's height stands in view once it covers half the viewport", () => {
  expect(standsInView(-500, 2_000, 800)).toBe(true);
  expect(standsInView(400, 2_000, 800)).toBe(true);
  expect(standsInView(401, 2_000, 800)).toBe(false);
});
