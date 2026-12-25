// @vitest-environment jsdom

import {
  COMMAND_KEY,
  type CommandKey,
  installCommandKey,
  SHORTCUT_KEY,
  type ShortcutChord,
} from "@repo/settings/shortcuts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { Shortcut } from "./shortcut.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const undo: (() => void)[] = [];

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  for (const each of undo.splice(0)) each();
});

function heard(commandKey: CommandKey, chord: ShortcutChord, spoken: boolean): string {
  undo.push(installCommandKey(commandKey));

  const container = document.createElement("div");
  const root: Root = createRoot(container);
  undo.push(() => act(() => root.unmount()));
  act(() => root.render(createElement(Shortcut, { chord, spoken })));
  const read = container.cloneNode(true);

  if (!(read instanceof HTMLElement)) throw new Error("no chord drawn");

  for (const hidden of read.querySelectorAll('[aria-hidden="true"]')) hidden.remove();

  return read.textContent;
}

const ENTER = { key: SHORTCUT_KEY.ENTER, option: true, shift: true } as const;

test.each([
  [COMMAND_KEY.META, ENTER, "Option Shift Command Return"],
  [COMMAND_KEY.CONTROL, ENTER, "Control Alt Shift Enter"],
  [COMMAND_KEY.META, { key: SHORTCUT_KEY.TAB, control: true, switching: true }, "Control Tab"],
  [COMMAND_KEY.META, { key: SHORTCUT_KEY.MINUS }, "Command Minus"],
  [COMMAND_KEY.META, { key: SHORTCUT_KEY.UP, bare: true }, "Up arrow"],
] as const)(
  "a spoken chord under the %s key is read by its keys' names",
  (commandKey, chord, name) => {
    expect(heard(commandKey, chord, true)).toBe(name);
  },
);

test("a chord beside words that already say it is not read", () => {
  expect(heard(COMMAND_KEY.META, ENTER, false)).toBe("");
});
