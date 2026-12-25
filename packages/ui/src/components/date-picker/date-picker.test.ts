// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { DatePicker, dateOfDay, dayOfDate } from "./date-picker.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const TODAY = "2026-12-24";

const roots: Root[] = [];

beforeEach(() => {
  const topLayer = document.createElement("style");
  topLayer.textContent = "[popover] { display: block !important; }";
  document.head.replaceChildren(topLayer);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function draw(value: string, onChange: (day: string) => void): HTMLButtonElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(DatePicker, {
        label: "Date",
        value: dateOfDay(value),
        today: dateOfDay(TODAY),
        min: dateOfDay(TODAY),
        onChange: (day) => onChange(dayOfDate(day)),
      }),
    ),
  );
  const field = container.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]');

  if (field === null) throw new Error("no field");

  return field;
}

function key(name: string): void {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  });
}

function focusedDay(): string | undefined {
  return document.activeElement instanceof HTMLElement
    ? document.activeElement.dataset.day
    : undefined;
}

test("the keyboard opens the calendar on the chosen day, stops at the earliest, and picks a day back to the field", () => {
  const changed: string[] = [];
  const field = draw("2026-12-25", (day) => changed.push(day));

  field.focus();
  key("ArrowDown");
  const opened = focusedDay();
  key("ArrowLeft");
  key("ArrowLeft");
  const stopped = focusedDay();
  key("PageDown");
  const paged = focusedDay();
  key("Enter");

  expect({ opened, stopped, paged, changed, focused: document.activeElement === field }).toEqual({
    opened: "2026-12-25",
    stopped: TODAY,
    paged: "2027-01-24",
    changed: ["2027-01-24"],
    focused: true,
  });
});

test("a day already past opens on the earliest day, and Escape leaves it as it was", () => {
  const changed: string[] = [];
  const field = draw("2026-11-02", (day) => changed.push(day));

  act(() => field.click());
  const opened = focusedDay();
  key("Escape");

  expect({
    opened,
    changed,
    expanded: field.getAttribute("aria-expanded"),
    focused: document.activeElement === field,
  }).toEqual({ opened: TODAY, changed: [], expanded: "false", focused: true });
});

test("stepping back to the first month keeps focus on its arrow, with the calendar open", () => {
  const field = draw("2027-01-05", () => undefined);

  act(() => field.click());
  const arrow = document.querySelector<HTMLButtonElement>('[aria-label="Previous month"]');
  act(() => arrow?.click());
  act(() => arrow?.focus());

  expect({
    off: arrow?.getAttribute("aria-disabled"),
    focused: document.activeElement === arrow,
    expanded: field.getAttribute("aria-expanded"),
  }).toEqual({ off: "true", focused: true, expanded: "true" });
});

test("error messages announce politely and required sets aria-required on the trigger", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  act(() =>
    root.render(
      createElement(DatePicker, {
        label: "Due date",
        hint: "Pick a weekday",
        required: true,
      }),
    ),
  );

  const trigger = container.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]');
  expect(trigger?.getAttribute("aria-required")).toBe("true");
  expect(container.querySelector(".ui-dpk__message")?.getAttribute("aria-live")).toBeNull();

  act(() =>
    root.render(
      createElement(DatePicker, {
        label: "Due date",
        error: "Date is required",
      }),
    ),
  );

  expect(trigger?.getAttribute("aria-required")).toBeNull();
  expect(container.querySelector(".ui-dpk__message")?.getAttribute("aria-live")).toBe("polite");
});
