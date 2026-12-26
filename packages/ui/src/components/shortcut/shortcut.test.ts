// @vitest-environment jsdom

import { createElement } from "react";
import { expect, test } from "vitest";
import type { ShownKeys } from "../../shortcut-keys.js";
import { mount } from "../../testing/mount.js";
import { Shortcut } from "./shortcut.js";

function heard(keys: ShownKeys, spoken: boolean): string {
  const read = document.createElement("div");
  read.innerHTML = mount(createElement(Shortcut, { keys, spoken })).innerHTML;

  for (const hidden of read.querySelectorAll('[aria-hidden="true"]')) hidden.remove();

  return read.textContent;
}

const ENTER = { glyphs: ["⌥", "⇧", "⌘", "⏎"], worded: false };

test.each([
  [ENTER, "Option Shift Command Return"],
  [{ glyphs: ["Ctrl", "Alt", "Shift", "⏎"], worded: true }, "Control Alt Shift Enter"],
  [{ glyphs: ["⌃", "⇥"], worded: false }, "Control Tab"],
  [{ glyphs: ["⌘", "−"], worded: false }, "Command Minus"],
  [{ glyphs: ["↑"], worded: false }, "Up arrow"],
])("spoken keys %o are read by their names", (keys, name) => {
  expect(heard(keys, true)).toBe(name);
});

test("a chord beside words that already say it is not read", () => {
  expect(heard(ENTER, false)).toBe("");
});
