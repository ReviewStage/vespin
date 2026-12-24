// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FormField, NumberField } from "../../index.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;

let entered: (number | undefined)[];

function StopAt(): React.JSX.Element {
  const [percent, setPercent] = useState<number | undefined>(80);

  return createElement(FormField, {
    label: "Stop at",
    children: (field) =>
      createElement(NumberField, {
        field,
        value: percent,
        onChange: setPercent,
        min: 1,
        max: 100,
        unit: "%",
        onEnter: () => entered.push(percent),
      }),
  });
}

function found<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);

  if (element === null) throw new Error(`${selector} is not drawn`);

  return element;
}

const input = () => found<HTMLInputElement>('[role="spinbutton"]');

function press(key: string): string {
  act(() => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });

  return input().value;
}

function type(value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  entered = [];
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  act(() => root.render(createElement(StopAt)));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
});

test("the arrows step by one, Page Up and Page Down by ten, and Home and End reach the bounds", () => {
  expect(
    [
      "ArrowUp",
      "ArrowDown",
      "PageDown",
      "PageUp",
      "PageUp",
      "PageUp",
      "PageUp",
      "Home",
      "ArrowDown",
      "End",
    ].map(press),
  ).toEqual(["81", "80", "70", "80", "90", "100", "100", "1", "1", "100"]);
});

test("a typed value steps from what was typed, and Enter takes it held to the bounds", () => {
  type("42");
  expect(press("PageUp")).toBe("52");

  act(() => input().focus());
  type("150");
  expect(press("Enter")).toBe("100");
  type("+");
  expect(press("Enter")).toBe("100");
  type("");
  expect(press("Enter")).toBe("");
  expect(entered).toEqual([100, 100, undefined]);
  expect(document.activeElement).toBe(input());
});

test("a typed value past a bound is drawn at the bound once the field is left", () => {
  act(() => input().focus());
  type("150");
  act(() => input().blur());

  expect(input().value).toBe("100");
});

test.each([
  ["42%", "80"],
  ["7.5", "8"],
  ["+", "80"],
])("typing %s leaves %s", (typed, left) => {
  act(() => input().focus());
  type(typed);
  act(() => input().blur());

  expect(input().value).toBe(left);
});

test("the unit is read with the value and stays out of it", () => {
  expect({
    value: input().value,
    now: input().getAttribute("aria-valuenow"),
    least: input().getAttribute("aria-valuemin"),
    most: input().getAttribute("aria-valuemax"),
    words: input().getAttribute("aria-valuetext"),
    drawn: found('span[aria-hidden="true"]').textContent,
    name: document.getElementById(input().getAttribute("aria-labelledby") ?? "")?.textContent,
  }).toEqual({
    value: "80",
    now: "80",
    least: "1",
    most: "100",
    words: "80%",
    drawn: "%",
    name: "Stop at",
  });
});

test("holding Increase keeps stepping and stops at the most", () => {
  vi.useFakeTimers();
  const increase = found<HTMLButtonElement>('button[aria-label="Increase"]');
  act(() => {
    increase.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }),
    );
  });
  expect(input().value).toBe("81");

  for (let held = 0; held < 100; held += 1) act(() => vi.advanceTimersByTime(60));
  expect(input().value).toBe("100");
  expect(increase.getAttribute("aria-disabled")).toBe("true");
});

test("the label is the input's own", () => {
  expect(found<HTMLLabelElement>("label").control).toBe(input());
});

test("pressing the unit puts the caret in the input", () => {
  act(() => {
    found('span[aria-hidden="true"]').dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }),
    );
  });

  expect(document.activeElement).toBe(input());
});
