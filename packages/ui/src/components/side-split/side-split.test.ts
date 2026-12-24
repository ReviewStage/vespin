// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SideSplit, sideSplitDrawn, useSideSplit } from "./side-split.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const BOUNDS = { MIN: 280, DEFAULT: 400, DEFAULT_SHARE: 0.4, DEFAULT_MAX: 720 } as const;

const MAIN_MIN = 400;

function drawn(room: number, width?: number): number {
  return sideSplitDrawn({ room, width, bounds: BOUNDS, mainMin: MAIN_MIN });
}

describe("sideSplitDrawn", () => {
  test("an undragged pane takes its share of the room", () => {
    expect(drawn(1200)).toBe(480);
    expect(drawn(1500)).toBe(600);
  });

  test("an undragged pane stays at its default on a normal window", () => {
    expect(drawn(900)).toBe(400);
  });

  test("an undragged pane stops at its reading width on a wide window", () => {
    expect(drawn(2400)).toBe(720);
  });

  test("an undragged pane leaves the main column its least width on a narrow window", () => {
    expect(drawn(740)).toBe(340);
    expect(drawn(600)).toBe(280);
  });

  test("a dragged width stands as the window grows", () => {
    expect(drawn(1200, 520)).toBe(520);
    expect(drawn(2400, 520)).toBe(520);
  });

  test("a dragged width is drawn within the room without being forgotten", () => {
    expect(drawn(800, 600)).toBe(400);
    expect(drawn(1400, 600)).toBe(600);
  });

  test("an unmeasured split draws the default or the dragged width", () => {
    expect(drawn(0)).toBe(400);
    expect(drawn(0, 520)).toBe(520);
  });

  test("a split without a share keeps its fixed default", () => {
    expect(
      sideSplitDrawn({
        room: 2400,
        width: undefined,
        bounds: { MIN: 160, DEFAULT: 200 },
        mainMin: 200,
      }),
    ).toBe(200);
  });
});

const observed: (() => void)[] = [];
const roots: Root[] = [];
let room = 0;

class StandInResizeObserver {
  readonly #heard: () => void;

  constructor(heard: () => void) {
    this.#heard = heard;
  }

  observe(): void {
    observed.push(this.#heard);
    this.#heard();
  }

  disconnect(): void {}
}

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  observed.splice(0);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function Split({ expanded = false }: { expanded?: boolean }): React.JSX.Element {
  const [width, setWidth] = useState<number | undefined>(undefined);

  const split = useSideSplit({
    open: true,
    expanded,
    width,
    bounds: BOUNDS,
    mainMin: MAIN_MIN,
    label: "Resize",
    onResize: setWidth,
  });

  return createElement(SideSplit, { split, main: null, side: null });
}

function drawSplit(props: { expanded?: boolean } = {}) {
  vi.stubGlobal("ResizeObserver", StandInResizeObserver);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, room, 600),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Split, props)));
  const pane = () => host.querySelector<HTMLElement>(".ui-side-split-pane") ?? host;

  const edge = () => {
    const found = host.querySelector<HTMLElement>("[role=separator]");

    if (found === null) throw new Error("no edge drawn");

    return found;
  };

  return { host, pane, edge };
}

function resizeTo(width: number): void {
  room = width;
  act(() => {
    for (const heard of observed) heard();
  });
}

test.each([
  [
    "a double-click",
    (edge: HTMLElement) => edge.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })),
  ],
  [
    "Enter",
    (edge: HTMLElement) =>
      edge.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
  ],
])("%s on the edge hands the pane back to its share of the room", (_, reset) => {
  room = 740;
  const { pane, edge: findEdge } = drawSplit();
  const edge = findEdge();
  act(() => {
    edge.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  });
  resizeTo(1500);
  expect(pane().style.width).toBe("324px");

  act(() => {
    reset(edge);
  });
  expect(pane().style.width).toBe("600px");

  resizeTo(1200);
  expect(pane().style.width).toBe("480px");
});

test("keys on the edge step, leap with Shift, and stop at the pane's ends", () => {
  room = 1200;
  const { edge: findEdge } = drawSplit();
  const edge = findEdge();

  const press = (key: string, shiftKey = false) => {
    act(() => {
      edge.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }));
    });

    return edge.getAttribute("aria-valuenow");
  };

  expect(edge.getAttribute("aria-valuenow")).toBe("480");
  expect(edge.getAttribute("aria-valuemin")).toBe("280");
  expect(edge.getAttribute("aria-valuemax")).toBe("800");
  expect(press("ArrowLeft")).toBe("496");
  expect(press("ArrowRight")).toBe("480");
  expect(press("ArrowLeft", true)).toBe("544");
  expect(press("ArrowRight", true)).toBe("480");
  expect(press("End")).toBe("800");
  expect(press("ArrowLeft", true)).toBe("800");
  expect(press("Home")).toBe("280");
  expect(press("ArrowRight", true)).toBe("280");
});

test("an expanded pane takes the whole room on a wide window", () => {
  room = 1500;
  const { host, pane } = drawSplit({ expanded: true });

  expect(pane().hasAttribute("data-alone")).toBe(true);
  expect(pane().style.width).toBe("");
  expect(host.querySelector("[role=separator]")).toBeNull();
});
