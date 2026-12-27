// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useKeyboardModality } from "./keyboard-modality.js";

function Probe() {
  useKeyboardModality();

  return null;
}

afterEach(() => {
  delete document.documentElement.dataset.keyboard;
});

test("a keydown without a key marks no keyboard modality and does not throw", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(createElement(Probe)));

  const autofill = new KeyboardEvent("keydown", { bubbles: true });
  Object.defineProperty(autofill, "key", { value: undefined });
  const input = document.createElement("input");
  document.body.append(input);

  const thrown: unknown[] = [];

  const noteError = (event: ErrorEvent) => {
    event.preventDefault();
    thrown.push(event.error);
  };

  window.addEventListener("error", noteError);
  input.dispatchEvent(autofill);
  window.removeEventListener("error", noteError);

  expect(thrown).toEqual([]);
  expect(document.documentElement.dataset.keyboard).toBeUndefined();

  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  expect(document.documentElement.dataset.keyboard).toBe("true");

  input.remove();
  await act(async () => root.unmount());
});

test("a key that moves focus marks the root until the pointer is pressed", async () => {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));

  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  expect(document.documentElement.dataset.keyboard).toBe("true");

  document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(document.documentElement.dataset.keyboard).toBeUndefined();

  await act(async () => root.unmount());
});
