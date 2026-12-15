// @vitest-environment jsdom

import { afterEach, expect, test, vi } from "vitest";
import { LINE_BOTTOM_CLASS, LINE_TOP_CLASS, watchSelected } from "./selected-fill-watch.js";

type Box = { top: number; bottom: number; left: number; right: number };

const LINE = { top: 0, bottom: 24 };

const CHIP = { top: 4, bottom: 20, left: 40, right: 140 };

const WORDS = { top: 4, bottom: 20, left: 50, right: 90 };

const stops: Array<() => void> = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
});

function rect({ top, bottom, left, right }: Box): DOMRect {
  // SAFETY: the watcher reads only these fields of a rectangle.
  return {
    top,
    bottom,
    left,
    right,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  } as DOMRect;
}

function rects(boxes: Box[]): DOMRectList {
  const list = boxes.map(rect);

  return Object.assign(list, { item: (index: number) => list[index] ?? null });
}

function drawChip() {
  const paragraph = document.createElement("p");
  const chip = document.createElement("span");
  const top = document.createElement("span");
  const bottom = document.createElement("span");
  const name = document.createElement("span");
  const before = document.createTextNode("Ask ");
  const label = document.createTextNode("Charles Pan");
  const after = document.createTextNode(" before it ships.");

  top.className = LINE_TOP_CLASS;
  bottom.className = LINE_BOTTOM_CLASS;
  chip.style.padding = "0px";
  chip.style.borderWidth = "0px";
  name.append(label);
  chip.append(top, bottom, name);
  paragraph.append(before, chip, after);
  document.body.append(paragraph);

  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    if (this !== chip) return rects([]);

    return rects([chip.dataset.selected === undefined ? CHIP : { ...CHIP, ...LINE }]);
  });

  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return rect({ ...LINE, left: 0, right: 0 });
  });

  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => rects([WORDS]),
  });

  stops.push(watchSelected(chip));

  return { chip, before, label, after };
}

function select(from: [Node, number], to: [Node, number]): void {
  const range = document.createRange();
  range.setStart(...from);
  range.setEnd(...to);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

test("a chip a selection leaves for one of its words fills its crossed side to the line", () => {
  const { chip, before, label, after } = drawChip();

  select([before, 0], [after, 3]);

  expect(chip.dataset.selected).toBe("");

  select([before, 0], [label, 4]);

  expect(chip.dataset.selected).toBeUndefined();
  expect(chip.hasAttribute("data-selected-part")).toBe(true);
  expect(chip.style.getPropertyValue("--ui-selected-top")).toBe("-4px");
  expect(chip.style.getPropertyValue("--ui-selected-bottom")).toBe("-4px");
  expect(chip.style.getPropertyValue("--ui-selected-left")).toBe("0px");
  expect(chip.style.getPropertyValue("--ui-selected-right")).toBe("50px");
});
