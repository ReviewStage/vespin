import { expect, it } from "vitest";
import { locatedPhrase } from "./description-notes.js";

it("finds no place for a phrase with no words", () => {
  expect(locatedPhrase("Rollout window", "")).toBeUndefined();
});
