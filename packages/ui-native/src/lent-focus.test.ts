import { expect, it } from "vitest";
import { lentFocus } from "./lent-focus.js";

function field() {
  const focus = lentFocus();
  const told: boolean[] = [];
  const asked: string[] = [];

  const hears = (focused: boolean) => {
    if (focus.tells(focused)) told.push(focused);
  };

  const doors = {
    blur: () => {
      asked.push("blur");
      hears(false);
    },
    focus: () => {
      asked.push("focus");
      hears(true);
    },
  };

  return { told, asked, hears, lend: () => focus.lend(doors) };
}

it("lends a focused field's focus and takes it back without telling of either", () => {
  const { told, asked, hears, lend } = field();
  hears(true);
  lend()();
  expect(asked).toEqual(["blur", "focus"]);
  expect(told).toEqual([true]);

  hears(false);
  expect(told).toEqual([true, false]);
});

it("leaves a field that has no focus alone", () => {
  const { told, asked, lend } = field();
  lend()();
  expect(asked).toEqual([]);
  expect(told).toEqual([]);
});
