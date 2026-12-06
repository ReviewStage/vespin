// @vitest-environment jsdom

import type { DayRange } from "@repo/features/day-range";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DateRangePicker } from "./date-range-picker.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const TODAY = "2026-12-06";

const roots: Root[] = [];

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function draw(value: DayRange, onChange: (range: DayRange) => void): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(DateRangePicker, {
        label: "Dates",
        value,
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

test("two days picked commit the range between them, held to its most days, and no day after today is offered", () => {
  const changed: DayRange[] = [];
  const container = draw({ from: "2026-11-30", to: TODAY }, (range) => changed.push(range));

  press(container.querySelector('[aria-haspopup="dialog"]'));
  const tomorrow = day(container, "2026-12-07")?.disabled;
  press(day(container, "2026-12-05"));
  press(container.querySelector('[aria-label="Previous month"]'));
  press(day(container, "2026-11-12"));

  expect([tomorrow, changed]).toEqual([true, [{ from: "2026-11-26", to: "2026-12-05" }]]);
});
