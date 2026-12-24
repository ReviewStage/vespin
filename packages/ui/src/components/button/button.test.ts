// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { Button, IconButton } from "./button.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const roots: Root[] = [];

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
  document.body.style.removeProperty("--ui-settle-delay");
});

function draw(element: React.JSX.Element): HTMLButtonElement {
  document.body.style.setProperty("--ui-settle-delay", "0ms");
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(element));
  const button = document.querySelector<HTMLButtonElement>("body > div:last-child > button");

  if (button === null) throw new Error("No button was drawn");

  return button;
}

const glyph = createElement("svg", { "data-glyph": "" });

test("a busy button keeps its words, rings in its icon's place, and refuses a press", () => {
  const onClick = vi.fn();

  const button = draw(
    createElement(Button, {
      icon: glyph,
      busy: true,
      busyLabel: "Saving",
      onClick,
      children: "Save",
    }),
  );

  act(() => button.click());

  expect(onClick).not.toHaveBeenCalled();
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(button.getAttribute("aria-label")).toBe("Saving");
  expect(button.dataset.loading).toBe("true");
  expect(button.textContent).toBe("Save");
  expect(button.querySelector(".ui-button-face")?.classList.contains("invisible")).toBe(false);
  expect(button.querySelectorAll(".ui-button-face > .ui-button-ring")).toHaveLength(1);
});

test("a busy button with no icon draws no ring, and a glyph alone gives way to one", () => {
  const words = draw(createElement(Button, { busy: true, busyLabel: "Saving", children: "Save" }));

  expect(words.querySelector(".ui-button-ring")).toBeNull();

  const icon = draw(
    createElement(IconButton, { icon: glyph, label: "Pin", busy: true, busyLabel: "Pinning" }),
  );

  expect(icon.querySelector(".ui-button-face")?.classList.contains("invisible")).toBe(true);
  expect(icon.querySelectorAll(".ui-button-ring")).toHaveLength(1);
});
