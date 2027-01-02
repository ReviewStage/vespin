import "../src/app/app.css";
import { SETTINGS_ROW_DENSITY, SettingsRow, SettingsRowMark, WaitingLine } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

const WORDS = "Getting a code";
const ALIGNED_WITHIN = 0.1;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

test.each(Object.values(SETTINGS_ROW_DENSITY))(
  "a %s row's waiting spinner centers under its mark, and the words start at its label",
  (density) => {
    const card = document.body.appendChild(document.createElement("div"));
    const root = createRoot(card);

    onTestFinished(() => {
      act(() => root.unmount());
      card.remove();
    });
    act(() =>
      root.render(
        h(SettingsRow, {
          label: "Codex",
          leading: h(SettingsRowMark, null, h("svg")),
          density,
          below: () => h(WaitingLine, { quiet: true, children: WORDS }),
        }),
      ),
    );

    const box = (part: string) => {
      const drawn = card.querySelector(part)?.getBoundingClientRect();

      if (drawn === undefined) throw new Error(`No ${part} drawn`);

      return { left: drawn.left, center: drawn.left + drawn.width / 2 };
    };

    const mark = box(".ui-settings-row-mark");
    const spinner = box(".ui-waiting-line > :first-child > *");
    const label = box(".ui-settings-row-label");
    const words = box(".ui-waiting-line > :last-child > *");

    expect(Math.abs(spinner.center - mark.center)).toBeLessThan(ALIGNED_WITHIN);
    expect(Math.abs(words.left - label.left)).toBeLessThan(ALIGNED_WITHIN);
  },
);
