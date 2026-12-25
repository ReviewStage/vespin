// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NumberInput } from "../../index.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;

let taken: (number | null)[];

function StopAt({ step = 1 }: { step?: number }): React.JSX.Element {
  const [percent, setPercent] = useState<number | null>(80);

  return createElement(NumberInput, {
    label: "Stop at",
    value: percent,
    onValueChange: (next: number | null) => {
      taken.push(next);
      setPercent(next);
    },
    min: 1,
    max: 100,
    step,
    unit: "%",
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
  taken = [];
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

test("a step of ten lands on multiples of ten between the bounds", () => {
  act(() => root.render(createElement(StopAt, { step: 10 })));

  expect(["ArrowUp", "ArrowUp", "ArrowDown", "Home", "ArrowUp", "ArrowDown"].map(press)).toEqual([
    "90",
    "100",
    "90",
    "1",
    "10",
    "1",
  ]);
  type("63");
  expect(press("ArrowUp")).toBe("70");
});

test("a typed value steps from what was typed", () => {
  type("42");

  expect(press("PageUp")).toBe("52");
});

test("Enter takes what was typed, held to the bounds, and an empty field as null", () => {
  type("150");
  expect(press("Enter")).toBe("100");
  type("");
  expect(press("Enter")).toBe("");
  expect(taken).toEqual([100, null]);
});

test("Escape drops what was typed before it reaches a dialog around the field", () => {
  const heard = vi.fn();
  document.addEventListener("keydown", heard);
  type("42");

  expect(press("Escape")).toBe("80");
  expect(taken).toEqual([]);
  expect(heard).not.toHaveBeenCalled();

  press("Escape");
  document.removeEventListener("keydown", heard);
  expect(heard).toHaveBeenCalledOnce();
});

test.each([
  ["150", "100"],
  ["42%", "42"],
  ["abc", ""],
  ["-", "80"],
])("typing %s and leaving the field leaves %s", (typed, left) => {
  act(() => input().focus());
  type(typed);
  act(() => input().blur());

  expect(input().value).toBe(left);
});

test("the field is named by its label and says its value with the unit", () => {
  expect({
    name: input().labels?.[0]?.textContent,
    now: input().getAttribute("aria-valuenow"),
    least: input().getAttribute("aria-valuemin"),
    most: input().getAttribute("aria-valuemax"),
    words: input().getAttribute("aria-valuetext"),
  }).toEqual({ name: "Stop at", now: "80", least: "1", most: "100", words: "80 %" });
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

test("pressing the unit puts the caret in the input", () => {
  const unit = [...document.querySelectorAll("span")].find((span) => span.textContent === "%");
  act(() => {
    unit?.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }),
    );
  });

  expect(document.activeElement).toBe(input());
});
