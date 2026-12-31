// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { TimePicker } from "../../index.js";

const roots: Root[] = [];

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  vi.restoreAllMocks();

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  document.body.onkeydown = null;
});

function drawn(start: string) {
  const held = { time: start, escaped: 0 };

  function Held(): React.JSX.Element {
    const [value, setValue] = useState(start);

    return createElement(TimePicker, {
      "aria-label": "Time",
      value,
      onChange: (time: string | null) => {
        if (time === null) return;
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

  const highlighted = () => host.querySelector("[data-active]")?.textContent;
  const isOpen = () => host.querySelector('[role="listbox"]') !== null;

  return { held, host, field, press, type, highlighted, isOpen };
}

test("typed shorthand moves the list, and Enter keeps it, off-list minutes included", () => {
  const { held, field, type, press, highlighted, isOpen } = drawn("02:00");

  for (const [words, time, row] of [
    ["930", "09:30", "9:30 AM"],
    ["9:30 pm", "21:30", "9:30 PM"],
    ["21.30", "21:30", "9:30 PM"],
    ["9", "09:00", "9:00 AM"],
    ["9:07", "09:07", "9:15 AM"],
  ] as const) {
    type(words);
    assert.equal(highlighted(), row, words);
    assert.equal(field.getAttribute("aria-expanded"), "true");
    assert.equal(held.time, time, words);
    press("Enter");
    assert.equal(held.time, time, words);
    assert.equal(isOpen(), false);
  }

  assert.equal(field.value, "9:07 AM");
});

test("leaving the field keeps a typed time and puts back the last one for other words", () => {
  const { held, field, type } = drawn("02:00");
  type("930");
  act(() => field.blur());
  assert.equal(held.time, "09:30");

  for (const words of ["9x", ""]) {
    act(() => field.focus());
    type(words);
    act(() => field.blur());
    assert.equal(held.time, "09:30");
    assert.equal(field.value, "9:30 AM");
  }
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

test("Escape closes the list, then undoes what was typed", () => {
  const { held, field, type, press, isOpen } = drawn("02:00");
  type("930");
  press("Escape");
  assert.equal(isOpen(), false);
  assert.equal(held.time, "09:30");
  press("Escape");
  assert.equal(field.value, "2:00 AM");
  assert.equal(held.time, "02:00");
  assert.equal(held.escaped, 0);
  press("Escape");
  assert.equal(held.escaped, 1);
});

test("pressing a time in the list picks it", () => {
  const { held, host, press, isOpen } = drawn("09:00");
  press("ArrowDown");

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

test("a press outside closes the list and leaves what was typed in the field", () => {
  const { field, type, isOpen } = drawn("02:00");
  type("930");
  act(() => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  assert.equal(isOpen(), false);
  assert.equal(field.value, "930");
});

test.each([
  { name: "below its field", field: [100, 100, 200, 32], list: [100, 136, 200, 264], up: false },
  { name: "above by the bottom", field: [100, 700, 200, 32], list: [100, 432, 200, 264], up: true },
  { name: "below in 160px of room", field: [100, 564, 200, 32], list: [100, 600, 200, 160] },
  { name: "above in less", field: [100, 565, 200, 32], list: [100, 297, 200, 264], up: true },
  { name: "inside the right edge", field: [930, 100, 80, 32], list: [896, 136, 120, 264] },
  { name: "inside the left edge", field: [-20, 100, 200, 32], list: [8, 136, 200, 264] },
  { name: "no wider than the window", field: [0, 100, 1024, 32], list: [8, 136, 1008, 264] },
])("the list opens $name", ({ field: [x, y, width, height], list, up = false }) => {
  vi.stubGlobal("innerWidth", 1024);
  vi.stubGlobal("innerHeight", 768);
  const { host, press } = drawn("09:00");
  const box = host.querySelector(".ui-tpk__box");
  assert.ok(box);
  vi.spyOn(box, "getBoundingClientRect").mockReturnValue(new DOMRect(x, y, width, height));
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(3080);
  press("ArrowDown");
  const drawnList = host.querySelector<HTMLElement>('[role="listbox"]');
  assert.ok(drawnList);
  const { left, top, width: wide, maxHeight } = drawnList.style;
  assert.deepEqual([left, top, wide, maxHeight].map(Number.parseFloat), list);
  assert.equal(drawnList.hasAttribute("data-up"), up);
});
