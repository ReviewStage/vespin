// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { WordFileChip } from "./file-chips.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

test("a picture chip in a message's words names its open comments and opens them, as a picture tile does", () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  const opened: string[] = [];
  const commentsOpened: string[] = [];

  act(() =>
    root.render(
      createElement(WordFileChip, {
        name: "expired-page.png",
        file: {
          name: "expired-page.png",
          mediaType: "image/png",
          url: "https://example.test/expired-page.png",
        },
        onOpen: (name) => opened.push(name),
        openComments: 2,
        onOpenComments: (name) => commentsOpened.push(name),
      }),
    ),
  );

  const count = [...container.querySelectorAll("button")].find(
    (button) => button.textContent?.includes("2 open comments") === true,
  );

  expect(count).toBeDefined();

  act(() => count?.click());

  expect(commentsOpened).toEqual(["expired-page.png"]);
  expect(opened).toEqual([]);
});
