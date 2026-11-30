// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { TileColumn, WorkspaceTilePress } from "./tile-column.js";

/**
 * tile-column.test.ts -- the column is a landmark named by its label; each
 * tile is a button named by its label alone, the workspace shown announced
 * as the page, and a press reaches the caller.
 */

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function mount(element: React.ReactElement): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));

  return container;
}

test("the column names its tiles by their labels, announces the one shown, and hands a press to the caller", () => {
  const pressed: string[] = [];

  const drawn = mount(
    createElement(TileColumn, {
      label: "Workspaces",
      children: [
        createElement(WorkspaceTilePress, {
          key: "relay",
          label: "Relay, shared with 4",
          current: true,
          onPress: () => {},
          children: createElement("span", null, "R"),
        }),
        createElement(WorkspaceTilePress, {
          key: "ledger",
          label: "Ledger",
          onPress: () => pressed.push("Ledger"),
          children: createElement("span", null, "L"),
        }),
      ],
    }),
  );

  expect(drawn.querySelector("nav")?.getAttribute("aria-label")).toBe("Workspaces");
  const [shown, other] = [...drawn.querySelectorAll("button")];
  expect(shown?.getAttribute("aria-label")).toBe("Relay, shared with 4");
  expect(shown?.getAttribute("aria-current")).toBe("page");
  expect(other?.hasAttribute("aria-current")).toBe(false);
  act(() => other?.click());
  expect(pressed).toEqual(["Ledger"]);
});
