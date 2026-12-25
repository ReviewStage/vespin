// @vitest-environment jsdom

import { act, createElement, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { LabeledRule } from "../labeled-rule/labeled-rule.js";
import { RESIZE_EDGE_SIDE, ResizeEdge, useResizeEdge } from "../resize-edge/resize-edge.js";
import { usePageSwipe } from "./use-page-swipe.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

class StandInResizeObserver {
  observe(): void {}

  disconnect(): void {}
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function Pages({ onStep }: { onStep: (step: 1 | -1) => void }): React.JSX.Element {
  const surface = useRef<HTMLDivElement>(null);
  usePageSwipe({ enabled: true, surface, onStep });

  const edge = useResizeEdge({
    side: RESIZE_EDGE_SIDE.LEFT,
    width: 320,
    bounds: { MIN: 280, DEFAULT: 320 },
    reserve: () => 0,
    label: "Resize",
    onResize: () => {},
  });

  return createElement(
    "div",
    { ref: surface },
    createElement("p", null, "page"),
    createElement(LabeledRule, null, "Today"),
    createElement("aside", null, createElement(ResizeEdge, { edge })),
  );
}

function touch(target: Element, type: string, clientX: number): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientX,
    }),
  );
}

test("a finger dragging a resize edge leaves the page where it is", () => {
  vi.stubGlobal("ResizeObserver", StandInResizeObserver);
  HTMLElement.prototype.setPointerCapture ??= () => {};

  const steps: number[] = [];
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() => root.render(createElement(Pages, { onStep: (step) => steps.push(step) })));

  const drag = (selector: string) => {
    const target = host.querySelector(selector);

    if (target === null) throw new Error(`no ${selector} drawn`);
    act(() => {
      touch(target, "pointerdown", 300);
      touch(target, "pointermove", 100);
      touch(target, "pointerup", 100);
    });
  };

  drag("aside [role=separator]");
  expect(steps).toEqual([]);

  drag("p");
  expect(steps).toEqual([1]);

  drag(".labeled-rule");
  expect(steps).toEqual([1, 1]);
  act(() => root.unmount());
});
