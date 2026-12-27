import "../src/app/app.css";
import { ROW_SEARCH } from "@repo/features/search-score";
import { SEARCHABLE_MENU_LAYER, SearchableMenu } from "@repo/ui";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

test.each([338, 280])("a menu %ipx wide gives a long last line its whole width", (width) => {
  const column = document.body.appendChild(document.createElement("div"));
  column.style.width = `${width}px`;
  const root = createRoot(column);

  onTestFinished(() => {
    act(() => root.unmount());
    column.remove();
  });
  act(() =>
    root.render(
      h(SearchableMenu, {
        layer: SEARCHABLE_MENU_LAYER.EMBEDDED,
        id: "models",
        label: "Model",
        rows: [],
        search: ROW_SEARCH,
        value: undefined,
        noMatch: "No models",
        onPick: () => undefined,
        onClose: () => undefined,
        onLeave: () => undefined,
        lastLine: {
          words: "Your Codex plan (dana.whitfield-montgomery@engineering.example.com)",
          end: "$27.76 at API prices Manage usage",
        },
      }),
    ),
  );

  const box = (part: string) => {
    const element = column.querySelector(`.ui-searchable-menu-last-line-${part}`);

    if (element === null) throw new Error(`Nothing drawn for ${part}`);

    return element.getBoundingClientRect();
  };

  const words = box("words");
  const end = box("end");

  expect(end.top).toBeGreaterThanOrEqual(words.bottom);
  expect(words.width).toBeGreaterThan(end.width);
  expect(end.right).toBeLessThanOrEqual(box("body").right);
});
