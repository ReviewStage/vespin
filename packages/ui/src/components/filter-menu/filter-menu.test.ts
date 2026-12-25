// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { FilterMenuButton, type FilterValue, useMenu } from "../../index.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

class StandInResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const roots: Root[] = [];

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StandInResizeObserver);
  vi.stubGlobal("CSS", { escape: (value: string) => value });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const GROUPS = [
  {
    id: "status",
    label: "Status",
    options: [
      { id: "todo", label: "Todo" },
      { id: "done", label: "Done" },
    ],
  },
  {
    id: "creator",
    label: "Creator",
    chipPrefix: "Creator: ",
    options: [{ id: "ada", label: "Ada" }],
  },
];

function Filtered({
  first,
  heard,
}: {
  first: FilterValue;
  heard: (value: FilterValue) => void;
}): React.JSX.Element {
  const menu = useMenu(true);
  const [value, setValue] = useState(first);

  return createElement(FilterMenuButton, {
    menu,
    groups: () => GROUPS,
    value,
    onChange: (next) => {
      heard(next);
      setValue(next);
    },
  });
}

function openMenu(first: FilterValue = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  const heard = vi.fn<(value: FilterValue) => void>();
  act(() => root.render(createElement(Filtered, { first, heard })));
  press(named("Filter"));

  return heard;
}

function named(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>("button")].find(
    (button) =>
      button.closest("[hidden]") === null &&
      (button.getAttribute("aria-label") ?? button.textContent ?? "").startsWith(name),
  );

  assert.ok(found, `no button named ${name}`);

  return found;
}

function press(button: HTMLElement): void {
  act(() => button.click());
}

function key(name: string): void {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  });
}

function dialog(): Element | null {
  return document.querySelector('[role="dialog"]');
}

test("the menu opens focused on its first group, and Escape closes it back onto its button", () => {
  openMenu();
  assert.equal(document.activeElement, named("Status"));
  key("Escape");
  assert.equal(dialog(), null);
  assert.equal(document.activeElement, named("Filter"));
});

test("arrow keys move through open groups only, and fold and open them", () => {
  openMenu();
  key("ArrowDown");
  assert.equal(document.activeElement, named("Todo"));
  key("End");
  assert.equal(document.activeElement, named("Creator"));
  key("ArrowRight");
  key("ArrowDown");
  assert.equal(document.activeElement, named("Ada"));
  key("ArrowLeft");
  assert.equal(document.activeElement, named("Creator"));
  assert.equal(named("Creator").getAttribute("aria-expanded"), "false");
  key("Home");
  assert.equal(document.activeElement, named("Status"));
});

test("picking an option keeps the menu open and the other groups' picks", () => {
  const heard = openMenu({ creator: ["ada"] });
  press(named("Todo"));
  assert.deepEqual(heard.mock.lastCall, [{ creator: ["ada"], status: ["todo"] }]);
  assert.equal(named("Todo").getAttribute("aria-checked"), "true");
  press(named("Todo"));
  assert.deepEqual(heard.mock.lastCall, [{ creator: ["ada"], status: [] }]);
});

test("removing a chip and clearing all leave the menu open with focus in its list", () => {
  const heard = openMenu({ status: ["todo", "done"], creator: ["ada"] });
  named("Remove Creator: Ada").focus();
  press(named("Remove Creator: Ada"));
  assert.deepEqual(heard.mock.lastCall, [{ status: ["todo", "done"], creator: [] }]);
  assert.equal(document.activeElement, named("Status"));
  named("Clear all").focus();
  press(named("Clear all"));
  assert.deepEqual(heard.mock.lastCall, [{}]);
  assert.equal(document.activeElement, named("Status"));
  assert.ok(named("Clear all").matches(":disabled"));
});

test("a pick whose option is no longer offered can still be cleared", () => {
  const heard = openMenu({ creator: ["gone"] });
  press(named("Clear all"));
  assert.deepEqual(heard.mock.lastCall, [{}]);
});

test("chips that do not fit on the line are counted at its end", () => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const at = [...(this.parentElement?.children ?? [])].indexOf(this);

    return this.classList.contains("ui-filter-menu__chip")
      ? new DOMRect(at * 100, 0, 100, 24)
      : new DOMRect(0, 0, 250, 24);
  });
  openMenu({ status: ["todo", "done"], creator: ["ada"] });
  assert.ok(named("Remove Todo"));
  assert.throws(() => named("Remove Done"));
  assert.match(dialog()?.textContent ?? "", /2 more/);
});
