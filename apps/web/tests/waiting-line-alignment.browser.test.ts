import "../src/app/app.css";
import { SettingsOrderedRows, SettingsRow, SettingsRowMark, WaitingLine } from "@repo/ui";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

const ALIGNED_WITHIN = 0.1;

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const leading = h(SettingsRowMark, null, h("svg"));
const waiting = () => h(WaitingLine, { quiet: true, children: "Getting a code" });

function drawn(children: ReactNode) {
  const card = document.body.appendChild(document.createElement("div"));
  const root = createRoot(card);

  onTestFinished(() => {
    act(() => root.unmount());
    card.remove();
  });
  act(() => root.render(children));

  return (part: string) => {
    const box = card.querySelector(part)?.getBoundingClientRect();

    if (box === undefined) throw new Error(`No ${part} drawn`);

    return { left: box.left, center: box.left + box.width / 2 };
  };
}

test.each([
  { where: "adding an account over indented accounts", gutter: true, adding: true },
  { where: "adding an account over flush accounts", gutter: false, adding: true },
  { where: "reconnecting an indented account", gutter: true, adding: false },
  { where: "reconnecting a flush account", gutter: false, adding: false },
])("$where waits under the account's mark, its words under the account's name", (row) => {
  const box = drawn([
    h(SettingsRow, {
      key: "provider",
      label: "Codex",
      leading,
      headsGutter: row.gutter,
      below: row.adding ? waiting : undefined,
    }),
    h(SettingsOrderedRows, {
      key: "accounts",
      label: "Codex",
      gutter: row.gutter,
      rows: [
        {
          key: "account",
          row: h(SettingsRow, {
            label: "dev@example.com",
            leading,
            below: row.adding ? undefined : waiting,
          }),
        },
      ],
    }),
  ]);

  const mark = box(".ui-settings-ordered-row .ui-settings-row-mark");
  const name = box(".ui-settings-ordered-row .ui-settings-row-label");
  const spinner = box(".ui-waiting-line > :first-child > *");
  const words = box(".ui-waiting-line > :last-child > *");

  expect(Math.abs(spinner.center - mark.center)).toBeLessThan(ALIGNED_WITHIN);
  expect(Math.abs(words.left - name.left)).toBeLessThan(ALIGNED_WITHIN);
});
