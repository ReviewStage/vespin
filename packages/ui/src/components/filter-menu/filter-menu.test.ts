// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { type FilterGroup, FilterMenu, useMenu } from "../../index.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

class StandInResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const roots: Root[] = [];

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StandInResizeObserver);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const FIELDS = [
  { id: "status", label: "Status", options: ["Todo", "Done"] },
  { id: "priority", label: "Priority", options: ["Urgent", "Low"] },
];

function Filtered({
  first,
  fields,
}: {
  first: readonly string[];
  fields: typeof FIELDS;
}): React.JSX.Element {
  const menu = useMenu(true);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(first));

  const groups = (): readonly FilterGroup[] =>
    fields.map(({ id, label, options }) => ({
      id,
      label,
      options: options.map((option) => ({
        id: option,
        label: option,
        checked: picked.has(option),
        onToggle: () =>
          setPicked((was) => {
            const next = new Set(was);

            if (!next.delete(option)) next.add(option);

            return next;
          }),
      })),
    }));

  return createElement(FilterMenu, {
    label: "Filter",
    placeholder: "Search filters",
    noMatch: "No filters match",
    menu,
    count: picked.size,
    groups,
    onClear: () => setPicked(new Set()),
  });
}

function opened(first: readonly string[] = [], fields = FIELDS): void {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(createElement(Filtered, { first, fields })));
  act(() => trigger().click());
}

function trigger(): HTMLElement {
  return (
    document.querySelector<HTMLElement>('button[aria-label="Filter"]') ?? assert.fail("a trigger")
  );
}

function rows(): string[] {
  return [...document.querySelectorAll('[role="option"]')].map((row) => {
    const label = row.querySelector(".ui-combobox-option-label")?.textContent ?? "";
    const checked = row.getAttribute("aria-checked");

    return checked === "true" ? `${label} ✓` : label;
  });
}

function field(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>('[role="combobox"]') ?? assert.fail("a field");
}

function lit(): string | undefined {
  return document
    .getElementById(field().getAttribute("aria-activedescendant") ?? "")
    ?.querySelector(".ui-combobox-option-label, .ui-menu-item-label")?.textContent;
}

function press(...keys: string[]): void {
  for (const key of keys) {
    act(() => {
      field().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }));
    });
  }
}

function type(words: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field(), words);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function clear(): HTMLButtonElement {
  return (
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Clear all",
    ) ?? assert.fail("a clear button")
  );
}

test("the menu opens on its first group while nothing filters", () => {
  opened();

  assert.deepEqual(rows(), ["Status", "Todo", "Done", "Priority"]);
});

test("the menu opens on the groups that filter", () => {
  opened(["Low"]);

  assert.deepEqual(rows(), ["Status", "Priority", "Urgent", "Low ✓"]);
});

test("the arrows open a group and fold it from any of its options, and Enter picks one and leaves the menu open", () => {
  opened();
  press("ArrowDown", "ArrowDown", "ArrowLeft");
  const folded = [rows(), lit()];
  press("ArrowDown", "ArrowRight", "ArrowDown", "Enter");

  assert.deepEqual(folded, [["Status", "Priority"], "Status"]);
  assert.deepEqual(rows(), ["Status", "Priority", "Urgent ✓", "Low"]);
  assert.equal(trigger().getAttribute("aria-description"), "1 selected");
});

test("a search finds options in folded groups, picks one, and hands the groups back once cleared", () => {
  opened();
  type("urg");
  const found = rows();
  press("Enter");
  type("");

  assert.deepEqual(found, ["Urgent"]);
  assert.deepEqual(rows(), ["Status", "Todo", "Done", "Priority"]);
  assert.equal(trigger().getAttribute("aria-description"), "1 selected");
});

test("one press clears every group's picks, and the button then has nothing to clear", () => {
  opened(["Todo", "Low"]);
  const counted = trigger().getAttribute("aria-description");
  act(() => clear().click());

  assert.equal(counted, "2 selected");
  assert.deepEqual(rows(), ["Status", "Todo", "Done", "Priority", "Urgent", "Low"]);
  assert.equal(trigger().getAttribute("aria-description"), null);
  assert.equal(clear().disabled, true);
  assert.equal(document.activeElement, field());
});

test("a pick stands as a chip above the groups, and removing the chip unpicks it with the menu left open", () => {
  opened(["Todo", "Low"]);

  const chips = () =>
    [...document.querySelectorAll('button[aria-label^="Remove "]')].map((button) =>
      button.getAttribute("aria-label"),
    );

  const shown = chips();
  act(() => document.querySelector<HTMLElement>('button[aria-label="Remove Todo"]')?.click());

  assert.deepEqual(shown, ["Remove Todo", "Remove Low"]);
  assert.deepEqual(chips(), ["Remove Low"]);
  assert.deepEqual(rows(), ["Status", "Todo", "Done", "Priority", "Urgent", "Low ✓"]);
  assert.equal(document.activeElement, field());
});

test("a lone group lists its options with nothing to fold", () => {
  opened([], FIELDS.slice(0, 1));

  assert.deepEqual(rows(), ["Todo", "Done"]);
});
