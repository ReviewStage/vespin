// @vitest-environment jsdom

import { act, createElement, createRef, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { relayout } from "../../testing/resize-observer.js";
import {
  VIRTUAL_ROW_KEY_ATTRIBUTE,
  VIRTUAL_ROWS_ANCHOR,
  VirtualRows,
  type VirtualRowsHandle,
} from "./virtual-rows.js";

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
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function laidOutScroller() {
  const box = document.createElement("div");
  let height = 0;
  let top = 0;

  const rowsHeight = () =>
    box.firstElementChild instanceof HTMLElement
      ? Number.parseFloat(box.firstElementChild.style.height) || 0
      : 0;

  const end = () => Math.max(0, rowsHeight() - height);

  Object.defineProperties(box, {
    clientHeight: { get: () => height },
    clientWidth: { get: () => (height === 0 ? 0 : 600) },
    scrollHeight: { get: () => Math.max(rowsHeight(), height) },
    scrollTop: {
      get: () => top,
      set: (at: number) => {
        const next = Math.min(Math.max(0, at), end());

        if (next === top) return;
        top = next;
        box.dispatchEvent(new Event("scroll"));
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
    shown: (row: HTMLElement) => {
      const at = Number.parseFloat(row.style.top) - top;

      return row.isConnected && at >= 0 && at + row.offsetHeight <= height;
    },
  };
}

function rowsMeasure(px: number) {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.hasAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE) ? px : 0;
  });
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

function firstFrameRows(keys: readonly string[]) {
  vi.useFakeTimers();
  rowsMeasure(ROW_PX * 2.5);
  const { box, open, shown } = laidOutScroller();
  document.body.append(box);
  const scroller: RefObject<HTMLElement | null> = { current: box };
  const handle = createRef<VirtualRowsHandle>();
  const root = createRoot(box);
  roots.push(root);

  act(() =>
    root.render(
      createElement(VirtualRows, {
        scroller,
        keys,
        estimate: ROW_PX,
        anchor: VIRTUAL_ROWS_ANCHOR.END,
        handle,
        children: (index: number) => createElement("div", null, keys[index]),
      }),
    ),
  );

  open(200);

  return {
    handle,
    shown,
    settle: () => {
      for (let frame = 0; frame < 4; frame += 1) {
        act(() => {
          relayout();
          vi.advanceTimersByTime(16);
        });
      }
    },
  };
}

test("a row already drawn in an end-anchored list's first frame is handed over once it shows", () => {
  const { handle, shown, settle } = firstFrameRows(KEYS.slice(0, 10));
  const handed: boolean[] = [];

  act(() => {
    handle.current?.bringIn("row-6", (row) => handed.push(shown(row)));
  });
  settle();

  expect(handed).toEqual([true]);
});

test("a row brought in after another is the only one handed over", () => {
  const { handle, settle } = firstFrameRows(KEYS.slice(0, 10));
  const handed: (string | null)[] = [];
  const hand = (row: HTMLElement) => handed.push(row.getAttribute(VIRTUAL_ROW_KEY_ATTRIBUTE));

  act(() => {
    handle.current?.bringIn("row-6", hand);
    handle.current?.bringIn("row-2", hand);
  });
  settle();

  expect(handed).toEqual(["row-2"]);
});

test("measuring mounting rows never calls flushSync from a React lifecycle method", () => {
  const errors: string[] = [];

  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });

  const { settle } = firstFrameRows(KEYS.slice(0, 10));
  settle();

  expect(errors.filter((message) => message.includes("flushSync"))).toEqual([]);
});
