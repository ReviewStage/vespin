import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import "../../tokens/tokens.css";
import "./date-picker.css";
import { DatePicker } from "./date-picker.js";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function opened(style: Partial<CSSStyleDeclaration>, dir: "ltr" | "rtl") {
  const container = document.createElement("div");
  container.dir = dir;
  Object.assign(container.style, { position: "fixed", width: "200px" }, style);
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(DatePicker, { "aria-label": "Date", defaultOpen: true })));
  const trigger = container.querySelector<HTMLElement>(".ui-dpk__trigger");
  const panel = container.querySelector<HTMLElement>(".ui-dpk__panel");

  if (trigger === null || panel === null) throw new Error("no calendar");

  return {
    field: trigger.getBoundingClientRect(),
    width: panel.offsetWidth,
    height: panel.offsetHeight,
    left: panel.offsetLeft,
    top: panel.offsetTop,
    up: panel.hasAttribute("data-up"),
  };
}

test("the calendar opens 6px under the field from its start edge, in either direction", () => {
  const ltr = opened({ left: "40px", top: "40px" }, "ltr");
  const rtl = opened({ right: "40px", top: "40px" }, "rtl");

  expect([ltr.left, ltr.top, ltr.up]).toEqual([ltr.field.left, ltr.field.bottom + 6, false]);
  expect([rtl.left, rtl.top, rtl.up]).toEqual([
    rtl.field.right - rtl.width,
    rtl.field.bottom + 6,
    false,
  ]);
});

test("the calendar slides in from the window's edge instead of turning to the field's other end", () => {
  const ltr = opened({ right: "20px", top: "40px" }, "ltr");
  const rtl = opened({ left: "20px", top: "40px" }, "rtl");

  expect(ltr.width).toBeGreaterThan(ltr.field.width);
  expect(ltr.left).toBe(document.documentElement.clientWidth - 8 - ltr.width);
  expect(rtl.left).toBe(8);
});

test("the calendar turns above a field with too little room below", () => {
  const { field, height, top, up } = opened({ left: "40px", bottom: "20px" }, "ltr");

  expect([top, up]).toEqual([field.top - 6 - height, true]);
});
