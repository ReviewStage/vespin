// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { Select, type SelectProps } from "../../index.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

const OPTIONS = [
  { value: "apple", label: "Apple" },
  { value: "banana", label: "Banana", disabled: true },
  { value: "blueberry", label: "Blueberry" },
  { value: "cherry", label: "Cherry" },
];

function drawn(props: Partial<SelectProps> = {}) {
  const picked: string[] = [];
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  roots.push(root);
  act(() =>
    root.render(
      createElement(Select, {
        "aria-label": "Fruit",
        options: OPTIONS,
        defaultValue: "apple",
        onChange: (value: string) => picked.push(value),
        ...props,
      }),
    ),
  );
  const field = box.querySelector<HTMLButtonElement>('[role="combobox"]');
  assert.ok(field);

  const press = (key: string) =>
    act(() => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });

  const active = () =>
    document.getElementById(field.getAttribute("aria-activedescendant") ?? "")?.textContent;

  const open = () => field.getAttribute("aria-expanded") === "true";

  return { box, field, picked, press, active, open };
}

test("the arrows step over an option that cannot be picked, and Enter picks", () => {
  const { field, picked, press, active, open } = drawn();
  press("ArrowDown");
  assert.equal(active(), "Apple");
  press("ArrowDown");
  assert.equal(active(), "Blueberry");
  press("Enter");
  assert.deepEqual(picked, ["blueberry"]);
  assert.equal(field.textContent, "Blueberry");
  assert.equal(open(), false);
});

test("a typed letter moves to the option it starts", () => {
  const { picked, press, active } = drawn();
  press("Enter");
  press("c");
  assert.equal(active(), "Cherry");
  assert.deepEqual(picked, []);
});

test("Escape and a press outside close the list with nothing picked", () => {
  const { picked, press, open } = drawn();
  const heard = vi.fn();
  document.body.addEventListener("keydown", heard);
  press("Enter");
  press("ArrowDown");
  heard.mockClear();
  press("Escape");
  assert.equal(open(), false);
  assert.equal(heard.mock.calls.length, 0);
  document.body.removeEventListener("keydown", heard);
  press("Enter");
  act(() => {
    document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  });
  assert.equal(open(), false);
  assert.deepEqual(picked, []);
});

test("a locked select stays shut and keeps its value", () => {
  const { field, picked, press, open } = drawn({ locked: "Only an admin can change this" });
  act(() => field.click());
  press("Enter");
  press("c");
  assert.equal(open(), false);
  assert.deepEqual(picked, []);
});

test("a member's own words are masked in the field and in its option", () => {
  const { box, press } = drawn({
    options: [{ value: "apple", label: "Ada's Mac", masked: true }],
  });

  press("Enter");
  assert.equal(box.querySelectorAll(".ph-mask").length, 2);
  assert.equal(box.querySelector("[title]"), null);
});

test("an option that acts opens from a typed letter without running, and runs again when picked while selected", () => {
  const { picked, press, open } = drawn({
    options: [
      { value: "apple", label: "Apple" },
      { value: "slack", label: "Slack", act: "Connect" },
    ],
  });

  press("s");
  assert.equal(open(), true);
  assert.deepEqual(picked, []);
  press("Enter");
  press("ArrowDown");
  press("Enter");
  assert.deepEqual(picked, ["slack", "slack"]);
});
