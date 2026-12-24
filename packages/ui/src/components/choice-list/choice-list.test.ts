// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { CHOICE_LOOK, CHOICE_SELECT, ChoiceList, type ChoiceSelect } from "./choice-list.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const OPTIONS = [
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

function Levels({ select }: { select: ChoiceSelect }): React.JSX.Element {
  const [value, setValue] = useState<readonly string[]>(["info"]);

  return createElement(ChoiceList<string>, {
    legend: "Levels",
    look: CHOICE_LOOK.PILL,
    options: OPTIONS,
    select,
    value,
    onChange: setValue,
  });
}

function draw(select: ChoiceSelect): HTMLElement {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(Levels, { select })));

  return container;
}

function named(container: HTMLElement, selector: string): (string | undefined)[] {
  return [...container.querySelectorAll<HTMLElement>(`button${selector}`)].map(
    (row) => row.dataset.value,
  );
}

function press(key: string): string | undefined {
  const target = document.activeElement;

  if (!(target instanceof HTMLElement)) throw new Error("Nothing holds the focus");
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });

  return document.activeElement instanceof HTMLElement
    ? document.activeElement.dataset.value
    : undefined;
}

const WALK = [
  ["ArrowRight", "debug"],
  ["ArrowDown", "error"],
  ["ArrowLeft", "debug"],
  ["ArrowUp", "info"],
  ["Home", "error"],
  ["End", "debug"],
] as const;

for (const select of [CHOICE_SELECT.ONE, CHOICE_SELECT.MANY]) {
  test(`picking ${select}: the group is one Tab stop, on its pick, and the keys walk past a disabled option`, () => {
    const container = draw(select);
    expect(named(container, '[tabindex="0"]')).toEqual(["info"]);

    act(() => container.querySelector<HTMLElement>('[data-value="info"]')?.focus());

    for (const [key, landed] of WALK) {
      expect(press(key), key).toBe(landed);
      expect(named(container, '[tabindex="0"]'), key).toEqual([landed]);
    }

    expect(named(container, '[aria-checked="true"]')).toEqual([
      select === CHOICE_SELECT.ONE ? "debug" : "info",
    ]);
  });
}
