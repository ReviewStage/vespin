// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test } from "vitest";
import { useKeyboardModality } from "./keyboard-modality.js";

/**
 * keyboard-modality.test.ts -- a keydown with no `key`, which Chrome fires when autofill
 * fills a field, moves nothing and throws nothing.
 */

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

  // A listener's throw is reported on the window, not out of dispatchEvent.
  const thrown: unknown[] = [];

  const noteError = (event: ErrorEvent) => {
    event.preventDefault();
    thrown.push(event.error);
  };

  window.addEventListener("error", noteError);
  input.dispatchEvent(autofill);
  window.removeEventListener("error", noteError);

  assert.deepEqual(thrown, []);
  assert.equal(document.documentElement.dataset.keyboard, undefined);

  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  assert.equal(document.documentElement.dataset.keyboard, "true");

  input.remove();
  await act(async () => root.unmount());
});
