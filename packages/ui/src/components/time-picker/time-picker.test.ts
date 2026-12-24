// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { TimePicker } from "../../index.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

class StandInResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StandInResizeObserver);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  document.body.onkeydown = null;
  vi.unstubAllGlobals();
});

function drawn(start: string) {
  const held = { time: start, escaped: 0 };

  function Held(): React.JSX.Element {
    const [value, setValue] = useState(start);

    return createElement(TimePicker, {
      label: "Time",
      value,
      onChange: (time: string) => {
        held.time = time;
        setValue(time);
      },
    });
  }

  const host = document.createElement("div");
  document.body.append(host);

  document.body.onkeydown = (event) => {
    if (event.key === "Escape") held.escaped += 1;
  };

  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Held)));
  const field = host.querySelector("input");
  assert.ok(field);
  act(() => field.focus());

  const press = (key: string) =>
    act(() => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });

  const type = (words: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, words);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });

  const highlighted = () => host.querySelector('[aria-selected="true"]')?.textContent;
  const isOpen = () => host.querySelector('[role="listbox"]') !== null;

  return { held, host, field, press, type, highlighted, isOpen };
}

test("typed shorthand sets the time, the list follows it, and Enter keeps an off-list minute", () => {
  const { held, field, type, press, highlighted, isOpen } = drawn("02:00");

  for (const [words, time] of [
    ["930", "09:30"],
    ["9:30 pm", "21:30"],
    ["21.30", "21:30"],
    ["2130", "21:30"],
    ["9", "09:00"],
    ["9:07", "09:07"],
  ] as const) {
    type(words);
    assert.equal(held.time, time, words);
  }

  assert.equal(highlighted(), "9:00 AM");
  assert.equal(field.getAttribute("aria-expanded"), "true");
  press("Enter");
  assert.equal(held.time, "09:07");
  assert.equal(field.value, "9:07 AM");
  assert.equal(isOpen(), false);
});

test("words that name no time put back the time from before typing", () => {
  const { held, field, type } = drawn("02:00");
  type("9");
  type("9x");
  assert.equal(held.time, "02:00");
  act(() => field.blur());
  assert.equal(field.value, "2:00 AM");
});

test("arrows open the list and move a step, paging moves an hour, and Enter picks", () => {
  const { held, field, press, highlighted, isOpen } = drawn("09:00");
  press("ArrowDown");
  assert.equal(isOpen(), true);
  assert.equal(highlighted(), "9:00 AM");
  press("ArrowDown");
  press("PageDown");
  assert.equal(highlighted(), "10:15 AM");
  assert.equal(
    document.getElementById(field.getAttribute("aria-activedescendant") ?? "")?.textContent,
    "10:15 AM",
  );
  assert.equal(held.time, "09:00");
  press("Enter");
  assert.equal(held.time, "10:15");
});

test("Escape closes the list, then undoes what was typed, then reaches the page", () => {
  const { held, field, type, press, isOpen } = drawn("02:00");
  type("930");
  press("Escape");
  assert.equal(isOpen(), false);
  assert.equal(held.time, "09:30");
  press("Escape");
  assert.equal(held.time, "02:00");
  assert.equal(field.value, "2:00 AM");
  assert.equal(held.escaped, 0);
  press("Escape");
  assert.equal(held.escaped, 1);
});

test("pressing a time in the list picks it", () => {
  const { held, host, field, isOpen } = drawn("09:00");
  act(() => field.click());

  const option = [...host.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (each) => each.textContent === "11:45 PM",
  );

  act(() => option?.click());
  assert.equal(held.time, "23:45");
  assert.equal(isOpen(), false);
});

test("the chevron opens and closes the list and leaves focus in the field", () => {
  const { host, field, isOpen } = drawn("09:00");
  act(() => field.blur());
  const toggle = host.querySelector("button");
  act(() => toggle?.click());
  assert.equal(isOpen(), true);
  assert.equal(document.activeElement, field);
  act(() => toggle?.click());
  assert.equal(isOpen(), false);
  assert.equal(document.activeElement, field);
});

test("a press outside closes the list and keeps what was typed, even where focus stays", () => {
  const { held, field, type, isOpen } = drawn("02:00");
  type("930");
  act(() => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  assert.equal(document.activeElement, field);
  assert.equal(isOpen(), false);
  assert.equal(held.time, "09:30");
  assert.equal(field.value, "9:30 AM");
});
