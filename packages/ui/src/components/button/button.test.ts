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

test("a busy button keeps its words, spins in its icon's place, and refuses a press", () => {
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
  expect(button.textContent).toBe("Save");
  expect(button.querySelector("[data-glyph]")).toBeNull();
  expect(button.querySelectorAll(".ui-button-spinner")).toHaveLength(1);
});

test("only the part of a button that changed enters again, and none does at first", () => {
  const box = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(box);

  const show = (words: string) =>
    act(() => box.render(createElement(Button, { icon: glyph, children: words })));

  const entering = () => [...document.querySelectorAll("[data-entering]")];

  show("Copy");
  expect(entering()).toHaveLength(0);

  show("Copied");
  expect(entering().map((part) => part.textContent)).toEqual(["Copied"]);
});

test("a button kept focusable while disabled refuses a press and says so", () => {
  const onClick = vi.fn();
  const onRefused = vi.fn();

  const button = draw(
    createElement(IconButton, {
      icon: glyph,
      label: "Send",
      disabled: true,
      focusableWhenDisabled: true,
      onClick,
      onRefused,
    }),
  );

  act(() => button.click());

  expect(button.disabled).toBe(false);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(onClick).not.toHaveBeenCalled();
  expect(onRefused).toHaveBeenCalledOnce();
});
