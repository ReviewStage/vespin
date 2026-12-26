// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { type DateRange, DateRangeChip, DateRangePicker } from "./date-range-picker.js";

const TODAY = "2026-12-06";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function draw(value: DateRange, onChange: (range: DateRange) => void): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(DateRangePicker, {
        label: "Dates",
        value,
        dates: `${value.from} to ${value.to}`,
        earlier: { from: "2026-11-23", to: "2026-11-29" },
        later: { from: TODAY, to: TODAY },
        today: TODAY,
        presets: [
          { value: "week", label: "Last 7 days", range: { from: "2026-11-30", to: TODAY } },
        ],
        maxDays: 10,
        onChange,
      }),
    ),
  );

  return container;
}

function press(element: Element | null): void {
  if (!(element instanceof HTMLElement)) throw new Error("nothing to press");
  act(() => element.click());
}

function day(container: HTMLElement, wanted: string): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>(`[data-day="${wanted}"]`);
}

test("two days picked commit the range between them, and no day after today is offered", () => {
  const changed: DateRange[] = [];
  const container = draw({ from: "2026-11-30", to: TODAY }, (range) => changed.push(range));

  press(container.querySelector('[aria-haspopup="dialog"]'));
  const tomorrow = day(container, "2026-12-07")?.disabled;
  press(day(container, "2026-12-05"));
  press(container.querySelector('[aria-label="Previous month"]'));
  press(day(container, "2026-11-12"));

  expect([tomorrow, changed]).toEqual([true, [{ from: "2026-11-12", to: "2026-12-05" }]]);
});

test("a date chip with no range reads Any time, picks a range with no cap, and Any time clears it", () => {
  const changed: (DateRange | undefined)[] = [];
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const drawChip = (value: DateRange | undefined) =>
    act(() =>
      root.render(
        createElement(DateRangeChip, {
          label: "Date",
          words: value === undefined ? "Any time" : `${value.from} to ${value.to}`,
          value,
          today: TODAY,
          presets: [
            { value: "week", label: "Last 7 days", range: { from: "2026-11-30", to: TODAY } },
          ],
          cleared: { value: "any", label: "Any time" },
          onChange: (range) => changed.push(range),
        }),
      ),
    );

  drawChip(undefined);
  const chip = container.querySelector('[aria-haspopup="dialog"]');
  const unset = { lit: chip?.getAttribute("data-lit"), words: chip?.textContent };
  press(chip);
  press(day(container, "2026-12-05"));
  press(container.querySelector('[aria-label="Previous month"]'));
  press(container.querySelector('[aria-label="Previous month"]'));
  press(day(container, "2026-10-12"));
  drawChip({ from: "2026-10-12", to: "2026-12-05" });
  const set = container.querySelector('[aria-haspopup="dialog"]')?.getAttribute("data-lit");
  press(container.querySelector('[aria-haspopup="dialog"]'));

  const anyTime = [...container.querySelectorAll<HTMLElement>("label, [role='radio']")].find(
    (each) => each.textContent?.trim() === "Any time",
  );

  press(anyTime ?? null);

  expect({ unset, set, changed }).toEqual({
    unset: { lit: null, words: "Any time" },
    set: "true",
    changed: [{ from: "2026-10-12", to: "2026-12-05" }, undefined],
  });
});
