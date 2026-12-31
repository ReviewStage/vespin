import { expect, test } from "vitest";
import { emptyRowHeight, keyboardInset } from "./keyboard-inset-model.js";

test("a list is inset by what the keyboard covers past the inset it already has", () => {
  expect(keyboardInset(undefined, 874, 34)).toBe(0);
  expect(keyboardInset(874, 874, 34)).toBe(0);
  expect(keyboardInset(546, 874, 34)).toBe(294);
  expect(keyboardInset(546, 874, 394)).toBe(0);
});

test("an empty state takes three quarters of what its list shows over the keyboard", () => {
  expect(emptyRowHeight(874, { top: 116, bottom: 34 }, 0)).toBe(543);
  expect(emptyRowHeight(694, { top: 0, bottom: 34 }, 294)).toBe(274.5);
  expect(emptyRowHeight(200, { top: 0, bottom: 21 }, 220)).toBe(0);
});
