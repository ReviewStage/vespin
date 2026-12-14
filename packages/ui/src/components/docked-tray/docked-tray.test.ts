// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import "../../testing/resize-observer.js";
import { DOCKED_TRAY_HEIGHT, DockedTray } from "./docked-tray.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WORDS = {
  reason: "Asked you",
  open: "Decide",
  close: "Hide",
  resize: "Resize ask",
} as const;

const QUESTION = "Which header should ship?";

const TRAY_WORDS = "Pick the dense header";

const CONTEXT_WORDS = "Here is what changed";

const PANE_HEIGHT = 800;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function Held(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState<number>(DOCKED_TRAY_HEIGHT.DEFAULT);

  return createElement(DockedTray, {
    label: "Ask on this page",
    words: WORDS,
    place: { label: "Release manager", glyph: null },
    summary: QUESTION,
    summaryWords: QUESTION,
    open,
    onOpenChange: setOpen,
    height,
    onResize: setHeight,
    context: CONTEXT_WORDS,
    children: TRAY_WORDS,
  });
}

function mount(): HTMLElement {
  const pane = document.body.appendChild(document.createElement("div"));
  pane.getBoundingClientRect = () => DOMRect.fromRect({ width: 600, height: PANE_HEIGHT });
  const root = createRoot(pane);
  roots.push(root);
  act(() => root.render(createElement(Held)));

  return pane;
}

function press(pane: HTMLElement): HTMLButtonElement | null {
  return pane.querySelector<HTMLButtonElement>("button[aria-expanded]");
}

function trayHeight(pane: HTMLElement): string | undefined {
  return pane.querySelector<HTMLElement>("section")?.style.getPropertyValue("--docked-tray-height");
}

function edge(pane: HTMLElement): HTMLElement | null {
  return pane.querySelector<HTMLElement>('[role="separator"]');
}

function pointer(type: string, clientY: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientY });
  Object.defineProperty(event, "pointerId", { value: 1 });

  return event;
}

test("starts as one quiet line the whole head opens, with the ask's words under its context, and folds back", () => {
  const pane = mount();

  expect(pane.textContent).toContain("Asked you");
  expect(pane.textContent).toContain(QUESTION);
  expect(pane.textContent).toContain("Release manager");
  expect(pane.textContent).not.toContain(TRAY_WORDS);
  expect(press(pane)?.getAttribute("aria-expanded")).toBe("false");
  expect(press(pane)?.textContent).toContain(QUESTION);
  expect(press(pane)?.getAttribute("aria-label")).toContain("Release manager");
  expect(press(pane)?.getAttribute("aria-label")).toContain("Asked you");
  expect(edge(pane)).toBeNull();

  act(() => press(pane)?.click());

  expect(pane.textContent).toContain(CONTEXT_WORDS);
  expect(pane.textContent).toContain(TRAY_WORDS);
  expect(press(pane)?.getAttribute("aria-expanded")).toBe("true");
  expect(pane.querySelectorAll("button button")).toHaveLength(0);

  act(() => press(pane)?.click());

  expect(pane.textContent).not.toContain(TRAY_WORDS);
  expect(press(pane)?.getAttribute("aria-expanded")).toBe("false");
});

test("drags its top edge up to grow, holds the pane's top quarter, keeps the height through a fold, and snaps back on a double click", () => {
  const pane = mount();
  act(() => press(pane)?.click());

  expect(trayHeight(pane)).toBe(`${DOCKED_TRAY_HEIGHT.DEFAULT}px`);
  const grip = edge(pane);

  if (grip === null) throw new Error("the open tray draws its resize edge");
  expect(grip.getAttribute("aria-orientation")).toBe("horizontal");
  grip.setPointerCapture = () => undefined;

  act(() => {
    grip.dispatchEvent(pointer("pointerdown", 500));
    window.dispatchEvent(pointer("pointermove", 400));
  });

  expect(trayHeight(pane)).toBe(`${DOCKED_TRAY_HEIGHT.DEFAULT + 100}px`);

  act(() => {
    window.dispatchEvent(pointer("pointermove", -1000));
    window.dispatchEvent(pointer("pointerup", -1000));
  });

  expect(trayHeight(pane)).toBe(`${PANE_HEIGHT * 0.75}px`);

  act(() => press(pane)?.click());
  act(() => press(pane)?.click());

  expect(trayHeight(pane)).toBe(`${PANE_HEIGHT * 0.75}px`);

  act(() => {
    edge(pane)?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  });

  expect(trayHeight(pane)).toBe(`${DOCKED_TRAY_HEIGHT.MIN}px`);

  act(() => {
    edge(pane)?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  });

  expect(trayHeight(pane)).toBe(`${DOCKED_TRAY_HEIGHT.DEFAULT}px`);
});
