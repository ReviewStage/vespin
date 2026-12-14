// @vitest-environment jsdom

import { act, createElement, createRef, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { relayout } from "../../testing/resize-observer.js";
import { VIRTUAL_ROWS_ANCHOR, VirtualRows, type VirtualRowsHandle } from "./virtual-rows.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ROW_PX = 40;

const KEYS = Array.from({ length: 20 }, (_, index) => `row-${index}`);

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function laidOutScroller() {
  const box = document.createElement("div");
  let height = 0;
  let top = 0;

  const end = () => Math.max(0, KEYS.length * ROW_PX - height);

  Object.defineProperties(box, {
    clientHeight: { get: () => height },
    clientWidth: { get: () => (height === 0 ? 0 : 600) },
    scrollHeight: { get: () => KEYS.length * ROW_PX },
    scrollTop: {
      get: () => top,
      set: (at: number) => {
        top = Math.min(Math.max(0, at), end());
      },
    },
    scrollTo: {
      value: (at: ScrollToOptions) => {
        box.scrollTop = at.top ?? top;
      },
    },
  });

  box.getBoundingClientRect = () => new DOMRect(0, 0, height === 0 ? 0 : 600, height);

  return {
    box,
    open: (shown: number) => {
      height = shown;
    },
  };
}

test("a row brought in before an end-anchored list first opens is not dropped for the end", () => {
  const { box, open } = laidOutScroller();
  document.body.append(box);
  const scroller: RefObject<HTMLElement | null> = { current: box };
  const handle = createRef<VirtualRowsHandle>();
  const root = createRoot(box);
  roots.push(root);

  const draw = () =>
    act(() =>
      root.render(
        createElement(VirtualRows, {
          scroller,
          keys: KEYS,
          estimate: ROW_PX,
          anchor: VIRTUAL_ROWS_ANCHOR.END,
          handle,
          children: (index: number) => createElement("div", null, KEYS[index]),
        }),
      ),
    );

  draw();
  act(() => {
    handle.current?.bringIn("row-0");
  });

  open(200);
  act(() => relayout());
  draw();

  expect(box.scrollTop).toBe(0);
});
