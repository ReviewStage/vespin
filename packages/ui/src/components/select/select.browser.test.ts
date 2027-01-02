import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import "../../tokens/tokens.css";
import "./select.css";
import { Select } from "./select.js";

const SMALL_TEXT = 4.5;

function luminance([r = 0, g = 0, b = 0]: Uint8ClampedArray): number {
  const linear = (channel: number) => {
    const c = channel / 255;

    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };

  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(ink: string, ground: string): number {
  const context = document.createElement("canvas").getContext("2d");

  if (!context) throw new Error("Canvas unavailable");

  const painted = (color: string) => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);

    return luminance(context.getImageData(0, 0, 1, 1).data);
  };

  const under = painted(ground);
  const over = painted(ink);

  return (Math.max(under, over) + 0.05) / (Math.min(under, over) + 0.05);
}

test.each(["light", "dark"])("a Select's hint reads on its %s field", async (theme) => {
  const page = document.documentElement;
  page.dataset.uiProfile = "desktop";
  page.dataset.uiTheme = theme;
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  root.render(createElement(Select, { "aria-label": "Fruit", options: [], hint: "Pick one" }));
  await expect.poll(() => box.querySelector(".ui-select__message")).not.toBeNull();
  const hint = box.querySelector(".ui-select__message");
  const field = box.querySelector('[role="combobox"]');

  if (!hint || !field) throw new Error("The Select did not draw");

  const reads = contrast(getComputedStyle(hint).color, getComputedStyle(field).backgroundColor);
  root.unmount();
  box.remove();
  expect(reads).toBeGreaterThanOrEqual(SMALL_TEXT);
});

const FRUIT = ["Apple", "Banana", "Cherry"].map((label) => ({ value: label, label }));

test.each([
  {
    where: "under its field, as wide as the field",
    field: { left: 20, top: 40, width: 240 },
    list: { left: 20, width: 240, up: false },
  },
  {
    where: "at its least width, held off the window's right edge",
    field: { right: 12, top: 40, width: 100 },
    list: { right: 8, width: 180, up: false },
  },
  {
    where: "over a field at the window's foot",
    field: { left: 20, bottom: 20, width: 240 },
    list: { left: 20, width: 240, up: true },
  },
])("a Select's list opens $where", async ({ field, list }) => {
  const box = document.body.appendChild(document.createElement("div"));
  box.style.position = "fixed";

  for (const [edge, px] of Object.entries(field)) box.style.setProperty(edge, `${px}px`);
  const root = createRoot(box);
  root.render(createElement(Select, { "aria-label": "Fruit", options: FRUIT }));
  await expect.poll(() => box.querySelector('[role="combobox"]')).not.toBeNull();
  const trigger = box.querySelector<HTMLElement>('[role="combobox"]');
  trigger?.click();
  await expect
    .poll(() => box.querySelector<HTMLElement>('[role="listbox"]')?.style.width)
    .toBeTruthy();
  const drawn = box.querySelector<HTMLElement>('[role="listbox"]');

  if (!trigger || !drawn) throw new Error("The Select did not open");
  const at = trigger.getBoundingClientRect();
  const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = drawn;
  root.unmount();
  box.remove();
  expect(width).toBe(list.width);
  expect(left).toBe(list.left ?? window.innerWidth - list.right - list.width);
  expect(list.up ? at.top - (top + height) : top - at.bottom).toBe(4);
});
