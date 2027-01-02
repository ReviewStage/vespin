// @vitest-environment jsdom

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SettingsOrderedRows } from "./settings-ordered-rows.js";

test("each movable row holds its own grip's gutter, so a copy carried out of the list keeps it", () => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    createElement(SettingsOrderedRows, {
      label: "Plans",
      onPointerDown: () => undefined,
      rows: [
        { key: "one", row: "One" },
        { key: "two", row: "Two" },
      ],
    }),
  );

  const gutters = [...host.querySelectorAll("li")].map((row) => row.dataset.gutter);

  expect(gutters).toEqual(["true", "true"]);
});
