// @vitest-environment jsdom

import { act, createElement, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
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

test("a scroll area says which edges hide content as it grows and scrolls, and its ref is the scroller", () => {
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

  const edges = () => ({
    above: frame.hasAttribute("data-more-above"),
    below: frame.hasAttribute("data-more-below"),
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
  expect(edges()).toEqual({ above: false, below: false, bar: false });
  grow(300);
  expect(edges()).toEqual({ above: false, below: true, bar: true });
  scrollTo(100);
  expect(edges()).toEqual({ above: true, below: true, bar: true });
  scrollTo(200);
  expect(edges()).toEqual({ above: true, below: false, bar: true });
});
