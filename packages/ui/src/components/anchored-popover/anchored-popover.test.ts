// @vitest-environment jsdom

import { act, createElement, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AnchoredPopover, POPOVER_ALIGN, PopoverPanel } from "../../index.js";
import { holdFrames, settleFrames } from "../../testing/frames.js";

class StandInResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", StandInResizeObserver);
  holdFrames();
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function EagerField(): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => field.current?.focus(), []);

  return createElement("input", { ref: field, "aria-label": "Note" });
}

function Hung(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return createElement(
    "div",
    null,
    createElement("button", { type: "button", onClick: () => setOpen(true) }, "Usage"),
    createElement(AnchoredPopover, {
      open,
      align: POPOVER_ALIGN.START,
      onPressAway: close,
      children: createElement(PopoverPanel, {
        open,
        title: "Usage",
        onDismiss: close,
        onLeave: close,
        takesFocus: false,
        children: createElement(EagerField),
      }),
    }),
  );
}

test.each([
  { closing: "a press on nothing", lands: "trigger" },
  { closing: "a press on another field", lands: "field" },
  { closing: "Escape", lands: "trigger" },
])("$closing closes the popover and leaves the focus on the $lands", async ({ closing, lands }) => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const field = document.body.appendChild(document.createElement("input"));
  act(() => root.render(createElement(Hung)));
  const trigger = document.querySelector("button");

  if (trigger === null) throw new Error("the trigger was not drawn");
  act(() => {
    trigger.focus();
    trigger.click();
  });
  const panel = document.querySelector<HTMLElement>('[role="dialog"]');
  expect(document.activeElement).toBe(panel?.querySelector("input"));

  act(() => {
    if (closing === "Escape") {
      panel?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    } else {
      const pressed = lands === "field" ? field : document.body;
      pressed.dispatchEvent(new Event("pointerdown", { bubbles: true }));

      if (lands === "field") field.focus();
    }
  });
  await settleFrames();

  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(lands === "field" ? field : trigger);
  act(() => root.unmount());
});
