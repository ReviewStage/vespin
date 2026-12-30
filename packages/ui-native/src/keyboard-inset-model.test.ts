import { expect, test } from "vitest";
import { keyboardInset } from "./keyboard-inset-model.js";

test("a list is inset by what the keyboard covers past the inset it already has", () => {
  expect(keyboardInset(undefined, 874, 34)).toBe(0);
  expect(keyboardInset(874, 874, 34)).toBe(0);
  expect(keyboardInset(546, 874, 34)).toBe(294);
  expect(keyboardInset(546, 874, 394)).toBe(0);
});
