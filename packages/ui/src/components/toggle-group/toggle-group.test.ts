// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { TOGGLE_GROUP_TYPE, ToggleGroup } from "./toggle-group.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ITEMS = [
  { value: "error", label: "Error" },
  { value: "warning", label: "Warning", disabled: true },
  { value: "info", label: "Info" },
  { value: "debug", label: "Debug" },
];

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function Many(): React.JSX.Element {
  const [value, onChange] = useState<readonly string[]>(["info"]);

  return createElement(ToggleGroup<string>, {
    "aria-label": "Levels",
    items: ITEMS,
    value,
    onChange,
  });
}

function One({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const [value, onChange] = useState<string | undefined>("info");

  return createElement(ToggleGroup<string>, {
    type: TOGGLE_GROUP_TYPE.SINGLE,
    "aria-label": "Level",
    items: ITEMS,
    value,
    readOnly,
    onChange,
  });
}

function draw(element: React.JSX.Element) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));

  const named = (selector: string) =>
    [...container.querySelectorAll(`button${selector}`)].map((button) => button.textContent);

  return {
    stops: () => named('[tabindex="0"]'),
    on: () => named('[aria-pressed="true"]'),
    press: (name: string) =>
      act(() =>
        [...container.querySelectorAll("button")]
          .find((button) => button.textContent === name)
          ?.click(),
      ),
  };
}

function key(name: string): string | null | undefined {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  });

  return document.activeElement?.textContent;
}

test("the group is one Tab stop, and the keys walk past a disabled item without pressing any", () => {
  const group = draw(createElement(Many));
  expect(group.stops()).toEqual(["Info"]);
  act(() => document.querySelector<HTMLElement>('[tabindex="0"]')?.focus());

  for (const [name, landed] of [
    ["ArrowRight", "Debug"],
    ["ArrowDown", "Error"],
    ["ArrowRight", "Info"],
    ["ArrowLeft", "Error"],
    ["ArrowUp", "Debug"],
    ["Home", "Error"],
    ["End", "Debug"],
  ] as const) {
    expect(key(name), name).toBe(landed);
    expect(group.stops(), name).toEqual([landed]);
  }

  expect(group.on()).toEqual(["Info"]);
});

test("picking many keeps the items' order, and pressing one again turns it off", () => {
  const group = draw(createElement(Many));
  group.press("Error");
  expect(group.on()).toEqual(["Error", "Info"]);
  group.press("Info");
  expect(group.on()).toEqual(["Error"]);
});

test("picking one replaces the last pick, and pressing it again clears it", () => {
  const group = draw(createElement(One, { readOnly: false }));
  group.press("Debug");
  expect(group.on()).toEqual(["Debug"]);
  group.press("Debug");
  expect(group.on()).toEqual([]);
});

test("a read-only group keeps its pick", () => {
  const group = draw(createElement(One, { readOnly: true }));
  group.press("Debug");
  expect(group.on()).toEqual(["Info"]);
});
