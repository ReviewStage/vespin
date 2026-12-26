import "../src/app/app.css";
import { Button, SETTINGS_ROW_DENSITY, SettingsRow } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

test.each(Object.values(SETTINGS_ROW_DENSITY))(
  "a %s row's label and control stay put when a form opens below",
  (density) => {
    const card = document.body.appendChild(document.createElement("div"));
    const root = createRoot(card);

    onTestFinished(() => {
      act(() => root.unmount());
      card.remove();
    });

    const tops = (open: boolean) => {
      act(() =>
        root.render(
          h(SettingsRow, {
            label: "Cursor",
            density,
            children: () => h(Button, { children: open ? "Cancel" : "Add" }),
            below: open ? () => h("form", null, "Key") : undefined,
          }),
        ),
      );

      return [".ui-settings-row-label", "button"].map(
        (part) => card.querySelector(part)?.getBoundingClientRect().top,
      );
    };

    const closed = tops(false);

    expect(closed).not.toContain(undefined);
    expect(tops(true)).toEqual(closed);
    expect(tops(false)).toEqual(closed);
  },
);
