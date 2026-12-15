import { onFontsSettled } from "../../fonts-settled.js";

export const LINE_MARK_CLASS = "ui-inline-ref-line";

const RISE = "--ui-inline-ref-rise";

const DROP = "--ui-inline-ref-drop";

type Reach = { chip: HTMLElement; rise: number; drop: number };

type Watch = { chips: Set<HTMLElement>; stop: () => void };

const watched = new Map<Document, Watch>();

function held(chip: HTMLElement): boolean {
  const selection = chip.ownerDocument.getSelection();

  return selection !== null && !selection.isCollapsed && selection.containsNode(chip, false);
}

function reachOf(chip: HTMLElement): Reach {
  const mark = chip.querySelector(`:scope > .${LINE_MARK_CLASS}`);
  const [box] = chip.getClientRects();

  if (mark === null || box === undefined) return { chip, rise: 0, drop: 0 };
  const line = mark.getBoundingClientRect();
  const style = getComputedStyle(chip);

  const top =
    box.top + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.borderTopWidth);

  const bottom =
    box.bottom -
    Number.parseFloat(style.paddingBottom) -
    Number.parseFloat(style.borderBottomWidth);

  return { chip, rise: Math.max(0, top - line.top), drop: Math.max(0, line.bottom - bottom) };
}

function choose({ chip, rise, drop }: Reach): void {
  chip.style.setProperty(RISE, `${rise}px`);
  chip.style.setProperty(DROP, `${drop}px`);
  chip.dataset.selected = "";
}

function release(chip: HTMLElement): void {
  delete chip.dataset.selected;
  chip.style.removeProperty(RISE);
  chip.style.removeProperty(DROP);
}

function markChosen(chips: Iterable<HTMLElement>): void {
  const entering: HTMLElement[] = [];
  const leaving: HTMLElement[] = [];

  for (const chip of chips) {
    const chosen = held(chip);

    if (chosen === (chip.dataset.selected !== undefined)) continue;
    (chosen ? entering : leaving).push(chip);
  }

  const reaches = entering.map(reachOf);

  for (const chip of leaving) release(chip);

  for (const reach of reaches) choose(reach);
}

function remeasure(chips: Iterable<HTMLElement>): void {
  const reaches = [...chips].flatMap((chip) =>
    chip.dataset.selected === undefined ? [] : [reachOf(chip)],
  );

  for (const reach of reaches) choose(reach);
}

function selectionChanged(event: Event): void {
  if (!(event.currentTarget instanceof Document)) return;
  const watch = watched.get(event.currentTarget);

  if (watch !== undefined) markChosen(watch.chips);
}

function watchOf(document: Document): Watch {
  const standing = watched.get(document);

  if (standing !== undefined) return standing;
  const chips = new Set<HTMLElement>();
  const stopFonts = onFontsSettled(() => remeasure(chips));

  document.addEventListener("selectionchange", selectionChanged);

  const watch = {
    chips,
    stop: () => {
      stopFonts();
      document.removeEventListener("selectionchange", selectionChanged);
    },
  };

  watched.set(document, watch);

  return watch;
}

export function watchSelected(chip: HTMLElement): () => void {
  const document = chip.ownerDocument;
  const watch = watchOf(document);

  watch.chips.add(chip);
  markChosen([chip]);

  return () => {
    release(chip);
    watch.chips.delete(chip);

    if (watch.chips.size > 0) return;
    watched.delete(document);
    watch.stop();
  };
}
