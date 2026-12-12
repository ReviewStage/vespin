// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { CaptionChipsFold } from "./caption-chips.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SUMMARY = "3 tasks, 7 agents";
const LINE = "Audit log export";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function HeldFold(): React.JSX.Element {
  const [open, setOpen] = useState(false);

  return createElement(CaptionChipsFold, {
    glyph: null,
    lead: "Started",
    summary: SUMMARY,
    open,
    onToggle: () => setOpen((was) => !was),
    children: LINE,
  });
}

function draw(): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(HeldFold)));

  return container;
}

test("a caption fold shows its summary alone until pressed, then its lines", () => {
  const drawn = draw();
  const toggle = drawn.querySelector("button");

  expect(toggle?.textContent?.trim()).toBe(SUMMARY);
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  expect(drawn.textContent).not.toContain(LINE);

  act(() => toggle?.click());

  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  expect(drawn.textContent).toContain(LINE);
});
