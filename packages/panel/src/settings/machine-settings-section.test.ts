// @vitest-environment jsdom

import { SETTINGS_ROWS_LOOK, SettingsRowsLookProvider } from "@repo/ui";
import { mountRoot } from "@repo/ui/testing/mount";
import { createElement } from "react";
import { expect, test } from "vitest";
import { MachineRemoveRow } from "./machine-settings-section.js";

test("a machine's Remove button is compact on a phone alone", () => {
  const sizeOn = (value: (typeof SETTINGS_ROWS_LOOK)[keyof typeof SETTINGS_ROWS_LOOK]) =>
    mountRoot(
      createElement(
        SettingsRowsLookProvider,
        { value },
        createElement(MachineRemoveRow, { locked: false, onRemove: () => {} }),
      ),
    )
      .container.querySelector("button")
      ?.getAttribute("data-size");

  expect(sizeOn(SETTINGS_ROWS_LOOK.PHONE)).toBe("compact");
  expect(sizeOn(SETTINGS_ROWS_LOOK.PAGE)).toBeNull();
});
