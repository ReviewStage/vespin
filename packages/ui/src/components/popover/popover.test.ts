// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Popover, type PopoverProps } from "../../index.js";
import { holdFrames, settleFrames } from "../../testing/frames.js";

let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  holdFrames();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Hung(props: Partial<PopoverProps>): React.JSX.Element {
  const [open, setOpen] = useState(false);

  return createElement(
    "div",
    null,
    createElement("button", { type: "button", onClick: () => setOpen(!open) }, "Usage"),
    createElement(Popover, {
      title: "Usage dates",
      ...props,
      open,
      onClose: () => setOpen(false),
      children: createElement("input", { "aria-label": "Note" }),
    }),
  );
}

const card = () => document.querySelector<HTMLElement>('[role="dialog"]');

function openFromTrigger(props: Partial<PopoverProps> = {}): HTMLElement {
  act(() => root.render(createElement(Hung, props)));
  const trigger = document.querySelector("button");

  if (trigger === null) throw new Error("the trigger was not drawn");
  act(() => {
    trigger.focus();
    trigger.click();
  });

  return trigger;
}

function press(target: Element): void {
  target.dispatchEvent(new Event("pointerdown", { bubbles: true }));
}

test.each([
  { closing: "a press on nothing", lands: "trigger" },
  { closing: "a press on another field", lands: "field" },
  { closing: "Escape", lands: "trigger" },
])("$closing closes the popover and leaves the focus on the $lands", async ({ closing, lands }) => {
  const field = document.body.appendChild(document.createElement("input"));
  const trigger = openFromTrigger();
  const inside = card()?.querySelector("input");
  expect(document.activeElement).toBe(inside);

  act(() => {
    if (closing === "Escape") {
      inside?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    } else {
      press(lands === "field" ? field : document.body);

      if (lands === "field") field.focus();
    }
  });
  await settleFrames();

  expect(card()).toBeNull();
  expect(document.activeElement).toBe(lands === "field" ? field : trigger);
});

test("one Escape closes the popover while a tooltip stands over its control", () => {
  const hideTooltip = (event: KeyboardEvent) => event.preventDefault();
  window.addEventListener("keydown", hideTooltip, true);
  openFromTrigger();
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  window.removeEventListener("keydown", hideTooltip, true);
  expect(card()).toBeNull();
});

test("moving the focus past the popover closes it", () => {
  const field = document.body.appendChild(document.createElement("input"));
  openFromTrigger();
  act(() => field.focus());
  expect(card()).toBeNull();
});

test("a menu opened from inside the popover keeps it open", () => {
  openFromTrigger();
  const menu = document.body.appendChild(document.createElement("div"));
  menu.setAttribute("role", "menu");
  const item = menu.appendChild(document.createElement("button"));
  act(() => {
    press(item);
    item.focus();
  });
  expect(card()).not.toBeNull();
});

function boxed(element: Element, box: { x: number; y: number; width: number; height: number }) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(box));
}

test.each([
  { at: { x: 100, y: 100, width: 80, height: 28 }, side: "bottom", align: "start" },
  { at: { x: 100, y: 700, width: 80, height: 28 }, side: "top", align: "start" },
  { at: { x: 900, y: 100, width: 80, height: 28 }, side: "bottom", align: "end" },
])("a trigger at $at.x, $at.y opens the card $side, $align", ({ at, side, align }) => {
  vi.stubGlobal("innerWidth", 1024);
  vi.stubGlobal("innerHeight", 768);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(200);
  const anchor = document.body.appendChild(document.createElement("div"));
  boxed(anchor, at);
  openFromTrigger({ anchor: { current: anchor } });
  expect(card()?.dataset).toMatchObject({ side, align });
});
