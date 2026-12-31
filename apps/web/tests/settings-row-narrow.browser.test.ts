import "../src/app/app.css";
import {
  Checkbox,
  MoreButton,
  SETTINGS_ROW_ALIGN,
  SETTINGS_ROW_CONTROLS,
  SettingsRow,
  SettingsRowValue,
} from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const MEMORY = "The release train leaves on Tuesday once every desktop build is signed. ".repeat(6);

test("a narrow first-line row shows all its words, its value under them", () => {
  const card = document.body.appendChild(document.createElement("div"));
  const root = createRoot(card);

  onTestFinished(() => {
    act(() => root.unmount());
    card.remove();
  });

  act(() =>
    root.render(
      h(SettingsRow, {
        leading: h(Checkbox, { label: "Select", checked: false, onChange: () => undefined }),
        label: MEMORY,
        align: SETTINGS_ROW_ALIGN.FIRST_LINE,
        controls: SETTINGS_ROW_CONTROLS.BESIDE_UNTIL_NARROW,
        children: () => h(SettingsRowValue, null, "12 recalls"),
        end: () => h(MoreButton, { thing: "Memory" }),
      }),
    ),
  );

  const label = card.querySelector(".ui-settings-row-label") ?? expect.fail("No label.");
  const value = card.querySelector(".ui-settings-row-value") ?? expect.fail("No value.");

  const laidOut = (width: number) => {
    card.style.width = `${width}px`;
    const words = document.createRange();
    words.selectNodeContents(label);

    return {
      words: words.getBoundingClientRect(),
      copy: label.parentElement?.getBoundingClientRect() ?? expect.fail("No copy."),
      value: value.getBoundingClientRect(),
    };
  };

  const wide = laidOut(640);
  expect(wide.value.left).toBeGreaterThanOrEqual(wide.copy.right);

  const narrow = laidOut(340);
  expect(narrow.words.right).toBeLessThanOrEqual(narrow.copy.right);
  expect(narrow.value.top).toBeGreaterThanOrEqual(narrow.words.bottom);
  expect(narrow.value.left).toBe(narrow.copy.left);
});
