import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { STAND_IN_ROW_SEARCH } from "../../testing/row-search.js";
import { SEARCHABLE_MENU_LAYER, SearchableMenu } from "./searchable-menu.js";

test("why a pinned row cannot be pressed opens above the row, clear of the menu's last line", async (t) => {
  const box = document.body.appendChild(document.createElement("div"));
  box.style.paddingTop = "120px";
  const root = createRoot(box);
  t.onTestFinished(() => {
    root.unmount();
    box.remove();
  });
  root.render(
    createElement(SearchableMenu, {
      id: "menu",
      label: "Model",
      rows: [{ id: "opus", label: "Opus" }],
      value: undefined,
      search: STAND_IN_ROW_SEARCH,
      noMatch: "No models match",
      onPick: () => undefined,
      onClose: () => undefined,
      onLeave: () => undefined,
      foot: [
        {
          id: "fast",
          label: "Fast",
          toggle: { on: false, onToggle: () => undefined },
          disabled: "No fast version of Opus",
        },
      ],
      lastLine: { words: "Your Claude plan" },
      layer: SEARCHABLE_MENU_LAYER.EMBEDDED,
    }),
  );

  const drawn = (selector: string, words: string) => {
    const element = [...document.querySelectorAll<HTMLElement>(selector)].find((each) =>
      each.textContent?.includes(words),
    );

    if (element === undefined) throw new Error(`${words} did not draw`);

    return element;
  };

  await expect.poll(() => document.querySelector("[data-steered]")).not.toBeNull();
  const fast = drawn("[data-steered]", "Fast");
  await userEvent.hover(fast);
  await expect.poll(() => document.querySelector('[role="tooltip"]')).not.toBeNull();

  const bottom = () =>
    drawn('[role="tooltip"]', "No fast version of Opus").getBoundingClientRect().bottom;

  await expect.poll(bottom).toBeGreaterThan(0);
  expect(bottom()).toBeLessThanOrEqual(fast.getBoundingClientRect().top);
  expect(bottom()).toBeLessThan(drawn("p", "Your Claude plan").getBoundingClientRect().top);
});
