import "../src/app/app.css";
import {
  Checkbox,
  MoreButton,
  RenamableName,
  SETTINGS_ROW_REACH,
  SETTINGS_ROWS_LOOK,
  SettingsRow,
  SettingsRowsLookProvider,
  Switch,
} from "@repo/ui";
import { act, Fragment, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

test("a phone row its menu covers leaves its checkbox, its name and its switch their own taps", () => {
  const card = document.body.appendChild(document.createElement("div"));
  card.style.width = "340px";
  const root = createRoot(card);

  onTestFinished(() => {
    act(() => root.unmount());
    card.remove();
  });

  act(() =>
    root.render(
      h(
        SettingsRowsLookProvider,
        { value: SETTINGS_ROWS_LOOK.PHONE },
        h(SettingsRow, {
          reach: SETTINGS_ROW_REACH.MENU,
          leading: h(Checkbox, { label: "Select", checked: false, onChange: () => undefined }),
          label: h(RenamableName, {
            value: "Work",
            label: "Name",
            editing: false,
            onBegin: () => undefined,
            onEnd: () => undefined,
          }),
          end: () =>
            h(
              Fragment,
              null,
              h(Switch, { label: "Use Work", checked: true, onChange: () => undefined }),
              h(MoreButton, { thing: "Work" }),
            ),
        }),
      ),
    ),
  );

  const part = (selector: string) =>
    card.querySelector(selector) ?? expect.fail(`No ${selector} in the row.`);

  const tapped = (selector: string) => {
    const { x, y, width, height } = part(selector).getBoundingClientRect();

    return document.elementFromPoint(x + width / 2, y + height / 2);
  };

  expect(part('[role="checkbox"]').contains(tapped('[role="checkbox"]'))).toBe(true);
  expect(part(".ui-renamable-name").contains(tapped(".ui-renamable-name"))).toBe(true);
  expect(part('[role="switch"]').contains(tapped('[role="switch"]'))).toBe(true);

  const row = part(".ui-settings-row").getBoundingClientRect();
  const bare = document.elementFromPoint(row.x + row.width / 2, row.y + row.height / 2);
  expect(part(".ui-settings-row-end > .ui-button").contains(bare)).toBe(true);
});
