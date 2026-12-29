import { expect, test } from "vitest";
import { personalNameChange, personalNameOf } from "./personal-name.js";

test("a typed personal name is trimmed, and a blank one is none", () => {
  expect(personalNameOf("  Robin ")).toBe("Robin");
  expect(personalNameOf("")).toBeNull();
  expect(personalNameOf("   ")).toBeNull();
});

test("a personal name is sent only once it differs from the one standing", () => {
  expect(personalNameChange(undefined, "Robin")).toBeUndefined();
  expect(personalNameChange(" Robin ", "Robin")).toBeUndefined();
  expect(personalNameChange(" ", undefined)).toBeUndefined();
  expect(personalNameChange("", null)).toBeUndefined();
  expect(personalNameChange(" Sam ", "Robin")).toBe("Sam");
  expect(personalNameChange("Robin", undefined)).toBe("Robin");
});

test("emptying a standing personal name clears it with null", () => {
  expect(personalNameChange("", "Robin")).toBeNull();
  expect(personalNameChange("  ", "Robin")).toBeNull();
});
