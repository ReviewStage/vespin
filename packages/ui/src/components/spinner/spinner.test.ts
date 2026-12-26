// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { Spinner } from "../../index.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function drawSpinner(label?: string): Element | null {
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  roots.push(root);
  act(() => root.render(createElement(Spinner, { label, delay: false })));

  return box.firstElementChild;
}

test("a labeled spinner is a status that says its label", () => {
  const spinner = drawSpinner("Loading members");

  expect(spinner?.getAttribute("role")).toBe("status");
  expect(spinner?.getAttribute("aria-hidden")).toBeNull();
  expect(spinner?.getAttribute("aria-label")).toBe("Loading members");
});

test.each([undefined, ""])("a spinner labeled %j is hidden from assistive tech", (label) => {
  const spinner = drawSpinner(label);

  expect(spinner?.getAttribute("role")).toBeNull();
  expect(spinner?.getAttribute("aria-hidden")).toBe("true");
});
