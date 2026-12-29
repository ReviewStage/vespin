// @vitest-environment jsdom

import { SETTINGS_ROWS_LOOK, SettingsRowsLookProvider } from "@repo/ui";
import { mountRoot } from "@repo/ui/testing/mount";
import { act, createElement } from "react";
import { expect, test } from "vitest";
import { MachineRemoveRow } from "./machine-settings-section.js";

test("a phone's Remove this machine row is one press, and takes none while locked", async () => {
  let removes = 0;

  const drawn = (locked: boolean) => {
    const { container } = mountRoot(
      createElement(
        SettingsRowsLookProvider,
        { value: SETTINGS_ROWS_LOOK.PHONE },
        createElement(MachineRemoveRow, {
          locked,
          onRemove: () => {
            removes += 1;
          },
        }),
      ),
    );

    const row = container.querySelector(".ui-settings-row");
    expect(row?.textContent).toBe("Remove this machine");

    return row?.querySelector("button") ?? expect.fail("the row takes a press");
  };

  const open = drawn(false);
  await act(async () => open.click());
  expect(removes).toBe(1);

  const locked = drawn(true);
  await act(async () => locked.click());
  expect(removes).toBe(1);
});
