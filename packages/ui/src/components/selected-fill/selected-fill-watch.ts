import { onFontsSettled } from "../../fonts-settled.js";

export const LINE_TOP_CLASS = "ui-selected-fill-top";

export const LINE_BOTTOM_CLASS = "ui-selected-fill-bottom";

const RISE = "--ui-selected-rise";

const DROP = "--ui-selected-drop";

const PART_STYLE = {
  TOP: "--ui-selected-top",
  BOTTOM: "--ui-selected-bottom",
  LEFT: "--ui-selected-left",
  RIGHT: "--ui-selected-right",
} as const;

const PART_ATTRIBUTE = "data-selected-part";

const RIGHT_TO_LEFT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/u;

const HELD = {
  NONE: "none",
  WHOLE: "whole",
  PART: "part",
} as const;

type Held = (typeof HELD)[keyof typeof HELD];

type Line = { top: number; bottom: number };

type Reach = { element: HTMLElement; rise: number; drop: number };

type Part = { element: HTMLElement; top: number; bottom: number; left: number; right: number };

type Watch = { elements: Set<HTMLElement>; stop: () => void };

const watched = new Map<Document, Watch>();

function selectedRange(element: HTMLElement): Range | undefined {
  const selection = element.ownerDocument.getSelection();

  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return undefined;

  return selection.getRangeAt(0);
}

function heldOf(element: HTMLElement): Held {
  const selection = element.ownerDocument.getSelection();

  if (selection === null || selection.isCollapsed || !selection.containsNode(element, true))
    return HELD.NONE;

  return selection.containsNode(element, false) ? HELD.WHOLE : HELD.PART;
}

function lineOf(element: HTMLElement): Line | undefined {
  const top = element.querySelector(`:scope > .${LINE_TOP_CLASS}`);
  const bottom = element.querySelector(`:scope > .${LINE_BOTTOM_CLASS}`);

  if (top === null || bottom === null) return undefined;

  return { top: top.getBoundingClientRect().top, bottom: bottom.getBoundingClientRect().bottom };
}

function reachOf(element: HTMLElement): Reach {
  const line = lineOf(element);

  if (line === undefined) return { element, rise: 0, drop: 0 };
  const boxes = [...element.getClientRects()];
  const box = boxes.find((rect) => rect.bottom > line.top && rect.top < line.bottom) ?? boxes[0];

  if (box === undefined) return { element, rise: 0, drop: 0 };
  const style = getComputedStyle(element);

  const contentTop =
    box.top + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.borderTopWidth);

  const contentBottom =
    box.bottom -
    Number.parseFloat(style.paddingBottom) -
    Number.parseFloat(style.borderBottomWidth);

  return {
    element,
    rise: Math.max(0, contentTop - line.top),
    drop: Math.max(0, line.bottom - contentBottom),
  };
}

function partOf(element: HTMLElement): Part | undefined {
  const range = selectedRange(element);
  const line = lineOf(element);
  const boxes = element.getClientRects();
  const box = boxes[0];

  if (range === undefined || line === undefined || boxes.length !== 1 || box === undefined)
    return undefined;
  const startsInside = element.contains(range.startContainer);

  if (startsInside === element.contains(range.endContainer)) return undefined;
  const style = getComputedStyle(element);

  if (style.direction === "rtl" || RIGHT_TO_LEFT.test(element.textContent ?? "")) return undefined;
  const inside = element.ownerDocument.createRange();
  inside.selectNodeContents(element);

  if (startsInside) inside.setStart(range.startContainer, range.startOffset);
  else inside.setEnd(range.endContainer, range.endOffset);
  const words = [...inside.getClientRects()].filter((rect) => rect.width > 0);

  if (words.length === 0) return undefined;
  const wordsFrom = Math.max(box.left, Math.min(...words.map((rect) => rect.left)));
  const wordsTo = Math.min(box.right, Math.max(...words.map((rect) => rect.right)));
  const from = startsInside ? wordsFrom : box.left;
  const to = startsInside ? box.right : wordsTo;

  if (to <= from) return undefined;
  const paddingLeft = box.left + Number.parseFloat(style.borderLeftWidth);
  const paddingTop = box.top + Number.parseFloat(style.borderTopWidth);
  const paddingBottom = box.bottom - Number.parseFloat(style.borderBottomWidth);

  return {
    element,
    top: Math.min(0, line.top - paddingTop),
    bottom: Math.min(0, paddingBottom - line.bottom),
    left: from - paddingLeft,
    right: to - paddingLeft,
  };
}

function choose({ element, rise, drop }: Reach): void {
  element.style.setProperty(RISE, `${rise}px`);
  element.style.setProperty(DROP, `${drop}px`);
  element.dataset.selected = "";
}

function release(element: HTMLElement): void {
  delete element.dataset.selected;
  element.style.removeProperty(RISE);
  element.style.removeProperty(DROP);
}

function fillPart({ element, top, bottom, left, right }: Part): void {
  element.style.setProperty(PART_STYLE.TOP, `${top}px`);
  element.style.setProperty(PART_STYLE.BOTTOM, `${bottom}px`);
  element.style.setProperty(PART_STYLE.LEFT, `${left}px`);
  element.style.setProperty(PART_STYLE.RIGHT, `${right}px`);
  element.setAttribute(PART_ATTRIBUTE, "");
}

function releasePart(element: HTMLElement): void {
  if (!element.hasAttribute(PART_ATTRIBUTE)) return;
  element.removeAttribute(PART_ATTRIBUTE);

  for (const property of Object.values(PART_STYLE)) element.style.removeProperty(property);
}

function markChosen(elements: Iterable<HTMLElement>): void {
  const entering: HTMLElement[] = [];
  const leaving: HTMLElement[] = [];
  const parted: HTMLElement[] = [];
  const unparted: HTMLElement[] = [];

  for (const element of elements) {
    const held = heldOf(element);

    if (held === HELD.PART) parted.push(element);
    else unparted.push(element);
    const chosen = held === HELD.WHOLE;

    if (chosen === (element.dataset.selected !== undefined)) continue;
    (chosen ? entering : leaving).push(element);
  }

  for (const element of leaving) release(element);
  const reaches = entering.map(reachOf);
  const parts = parted.map((element) => ({ element, part: partOf(element) }));

  for (const element of unparted) releasePart(element);

  for (const reach of reaches) choose(reach);

  for (const { element, part } of parts) {
    if (part === undefined) releasePart(element);
    else fillPart(part);
  }
}

function remeasure(elements: Iterable<HTMLElement>): void {
  const standing = [...elements];

  const reaches = standing.flatMap((element) =>
    element.dataset.selected === undefined ? [] : [reachOf(element)],
  );

  for (const reach of reaches) choose(reach);
  markChosen(standing);
}

function selectionChanged(event: Event): void {
  if (!(event.currentTarget instanceof Document)) return;
  const watch = watched.get(event.currentTarget);

  if (watch !== undefined) markChosen(watch.elements);
}

function watchOf(document: Document): Watch {
  const standing = watched.get(document);

  if (standing !== undefined) return standing;
  const elements = new Set<HTMLElement>();
  const stopFonts = onFontsSettled(() => remeasure(elements));
  const view = document.defaultView;
  let frame: number | undefined;

  const resized = () => {
    if (view === null || frame !== undefined) return;
    frame = view.requestAnimationFrame(() => {
      frame = undefined;
      remeasure(elements);
    });
  };

  document.addEventListener("selectionchange", selectionChanged);
  view?.addEventListener("resize", resized);

  const watch = {
    elements,
    stop: () => {
      stopFonts();
      document.removeEventListener("selectionchange", selectionChanged);
      view?.removeEventListener("resize", resized);

      if (frame !== undefined) view?.cancelAnimationFrame(frame);
    },
  };

  watched.set(document, watch);

  return watch;
}

export function watchSelected(element: HTMLElement): () => void {
  const document = element.ownerDocument;
  const watch = watchOf(document);

  watch.elements.add(element);
  markChosen([element]);

  return () => {
    release(element);
    releasePart(element);
    watch.elements.delete(element);

    if (watch.elements.size > 0) return;
    watched.delete(document);
    watch.stop();
  };
}
