import { COMMAND_KEY, installCommandKey, SHORTCUT_KEY } from "@repo/settings/shortcuts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Shortcut } from "./shortcut.js";

const CHORD = { key: SHORTCUT_KEY.ENTER, option: true, shift: true } as const;

function drawn(spoken: boolean): string {
  return renderToStaticMarkup(createElement(Shortcut, { chord: CHORD, spoken }));
}

test.each([
  [COMMAND_KEY.META, "Option Shift Command Return"],
  [COMMAND_KEY.CONTROL, "Control Alt Shift Enter"],
])("a spoken chord under the %s key is named by its keys", (commandKey, name) => {
  const restore = installCommandKey(commandKey);

  try {
    expect(drawn(true)).toContain(`role="img" aria-label="${name}"`);
  } finally {
    restore();
  }
});

test("a chord beside words that already say it is hidden from screen readers", () => {
  expect(drawn(false)).toContain('aria-hidden="true"');
  expect(drawn(false)).not.toContain("aria-label");
});
