// @vitest-environment jsdom

import { act, createElement, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { relayout } from "../../testing/resize-observer.js";
import { SCROLL_FADE, ScrollArea } from "./scroll-area.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

test("a scroll area says which edges hide content as it grows and scrolls, its ref is the scroller, and its track pages", () => {
  const scroller = createRef<HTMLDivElement>();
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  act(() =>
    root?.render(
      createElement(ScrollArea, {
        ref: scroller,
        role: "region",
        fade: SCROLL_FADE.EDGES,
        children: createElement("p", null, "Rows"),
      }),
    ),
  );
  const box = scroller.current;
  const frame = container.firstElementChild;

  if (box === null || frame === null) throw new Error("the scroll area drew nothing");
  const bar = frame.querySelector('[data-slot="scroll-bar"]');

  const hidden = (edge: string) =>
    box.style.getPropertyValue(`--ui-scroll-fade-${edge}`).match(/[\d.]+(?=px)/u)?.[0];

  const edges = () => ({
    above: hidden("start"),
    below: hidden("end"),
    bar: bar?.hasAttribute("data-overflows"),
  });

  const grow = (content: number) => {
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 100 });
    Object.defineProperty(box, "scrollHeight", { configurable: true, value: content });
    relayout();
  };

  const scrollTo = (top: number) => {
    box.scrollTop = top;
    box.dispatchEvent(new Event("scroll"));
  };

  expect(box.getAttribute("role")).toBe("region");
  grow(100);
  expect(edges()).toEqual({ above: "0", below: "0", bar: false });
  grow(300);
  expect(edges()).toEqual({ above: "0", below: "200", bar: true });
  scrollTo(100);
  expect(edges()).toEqual({ above: "100", below: "100", bar: true });
  scrollTo(200);
  expect(edges()).toEqual({ above: "200", below: "0", bar: true });

  const pressed: string[] = [];
  box.addEventListener("pointerdown", () => pressed.push("scroller"));
  const scrollBy = vi.fn<(by?: ScrollToOptions | number) => void>();
  box.scrollBy = scrollBy;

  const thumb = bar?.firstElementChild;

  if (!thumb) throw new Error("the scroll bar has no thumb");
  thumb.getBoundingClientRect = () => new DOMRect(0, 40, 10, 20);
  bar.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientY: 10 }));
  bar.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientY: 90 }));
  expect(scrollBy.mock.calls).toEqual([
    [{ top: -90, behavior: "smooth" }],
    [{ top: 90, behavior: "smooth" }],
  ]);
  expect(pressed).toEqual(["scroller", "scroller"]);
});
