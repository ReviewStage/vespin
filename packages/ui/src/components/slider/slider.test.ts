// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { SLIDER_LOOK, Slider, type SliderSegment } from "./slider.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

const SEGMENTS: readonly SliderSegment[] = [
  { label: "Sign in", start: 0, end: 18, valueText: "0:00" },
  { label: "Create workspace", start: 18, end: 42, valueText: "0:18" },
  { label: "Verify invite", start: 42, end: 60, valueText: "0:42" },
];

function mount(element: React.JSX.Element): HTMLDivElement {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));

  return container;
}

test("segmented slider renders one jump button per chapter and seeks to its start on click", () => {
  const sought: number[] = [];

  const container = mount(
    createElement(Slider, {
      label: "Chapters",
      value: 20,
      max: 60,
      look: SLIDER_LOOK.SEGMENTED,
      segments: SEGMENTS,
      onChange: (next) => sought.push(next),
    }),
  );

  const buttons = [...container.querySelectorAll("button")];
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "Sign in · 0:00",
    "Create workspace · 0:18",
    "Verify invite · 0:42",
  ]);

  act(() => {
    buttons[2]?.click();
  });

  expect(sought).toEqual([42]);
});

test("segmented slider falls back to the plain slider track when no segments are provided", () => {
  const container = mount(
    createElement(Slider, {
      label: "Seek",
      value: 10,
      max: 60,
      look: SLIDER_LOOK.SEGMENTED,
      segments: [],
      onChange: () => undefined,
    }),
  );

  expect(container.querySelectorAll("button")).toHaveLength(0);
  expect(container.querySelector('input[type="range"]')).not.toBeNull();
});
