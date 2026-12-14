// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { DockedTray } from "./docked-tray.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WORDS = { reason: "Asked you", open: "Decide", close: "Hide" } as const;

const QUESTION = "Which header should ship?";

const TRAY_WORDS = "Pick the dense header";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function Held(): React.JSX.Element {
  const [open, setOpen] = useState(false);

  return createElement(DockedTray, {
    label: "Ask on this page",
    words: WORDS,
    place: { label: "Release manager", glyph: null },
    summary: QUESTION,
    summaryWords: QUESTION,
    open,
    onOpenChange: setOpen,
    children: TRAY_WORDS,
  });
}

test("starts as one quiet line, opens into the tray on Decide, and folds back on Hide", () => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(Held)));

  const press = () => container.querySelector<HTMLButtonElement>("button[aria-expanded]");

  expect(container.textContent).toContain("Asked you");
  expect(container.textContent).toContain(QUESTION);
  expect(container.textContent).toContain("Release manager");
  expect(container.textContent).not.toContain(TRAY_WORDS);
  expect(press()?.getAttribute("aria-label")).toBe("Decide");
  expect(press()?.getAttribute("aria-expanded")).toBe("false");

  act(() => press()?.click());

  expect(container.textContent).toContain(TRAY_WORDS);
  expect(press()?.getAttribute("aria-label")).toBe("Hide");
  expect(press()?.getAttribute("aria-expanded")).toBe("true");

  act(() => press()?.click());

  expect(container.textContent).not.toContain(TRAY_WORDS);
  expect(press()?.getAttribute("aria-label")).toBe("Decide");
});
