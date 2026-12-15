import { onFontsSettled } from "../../fonts-settled.js";

export const LINE_TOP_CLASS = "ui-selected-fill-top";

export const LINE_BOTTOM_CLASS = "ui-selected-fill-bottom";

const RISE = "--ui-selected-rise";

const DROP = "--ui-selected-drop";

type Reach = { element: HTMLElement; rise: number; drop: number };

type Watch = { elements: Set<HTMLElement>; stop: () => void };

const watched = new Map<Document, Watch>();

function held(element: HTMLElement): boolean {
  const selection = element.ownerDocument.getSelection();

  return selection !== null && !selection.isCollapsed && selection.containsNode(element, false);
}

function reachOf(element: HTMLElement): Reach {
  const top = element.querySelector(`:scope > .${LINE_TOP_CLASS}`);
  const bottom = element.querySelector(`:scope > .${LINE_BOTTOM_CLASS}`);

  if (top === null || bottom === null) return { element, rise: 0, drop: 0 };
  const lineTop = top.getBoundingClientRect().top;
  const lineBottom = bottom.getBoundingClientRect().bottom;
  const boxes = [...element.getClientRects()];
  const box = boxes.find((rect) => rect.bottom > lineTop && rect.top < lineBottom) ?? boxes[0];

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
    rise: Math.max(0, contentTop - lineTop),
    drop: Math.max(0, lineBottom - contentBottom),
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

function markChosen(elements: Iterable<HTMLElement>): void {
  const entering: HTMLElement[] = [];
  const leaving: HTMLElement[] = [];

  for (const element of elements) {
    const chosen = held(element);

    if (chosen === (element.dataset.selected !== undefined)) continue;
    (chosen ? entering : leaving).push(element);
  }

  const reaches = entering.map(reachOf);

  for (const element of leaving) release(element);

  for (const reach of reaches) choose(reach);
}

function remeasure(elements: Iterable<HTMLElement>): void {
  const reaches = [...elements].flatMap((element) =>
    element.dataset.selected === undefined ? [] : [reachOf(element)],
  );

  for (const reach of reaches) choose(reach);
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

  document.addEventListener("selectionchange", selectionChanged);

  const watch = {
    elements,
    stop: () => {
      stopFonts();
      document.removeEventListener("selectionchange", selectionChanged);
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
    watch.elements.delete(element);

    if (watch.elements.size > 0) return;
    watched.delete(document);
    watch.stop();
  };
}
