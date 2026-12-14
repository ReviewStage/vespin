export const LINE_MARK_CLASS = "ui-inline-ref-line";

const RISE = "--ui-inline-ref-rise";

const DROP = "--ui-inline-ref-drop";

type Reach = { chip: HTMLElement; rise: number; drop: number };

const watched = new Map<Document, Set<HTMLElement>>();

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

function selectionChanged(event: Event): void {
  if (!(event.currentTarget instanceof Document)) return;
  const chips = watched.get(event.currentTarget);

  if (chips !== undefined) markChosen(chips);
}

export function watchSelected(chip: HTMLElement): () => void {
  const document = chip.ownerDocument;
  const chips = watched.get(document) ?? new Set<HTMLElement>();

  if (chips.size === 0) {
    watched.set(document, chips);
    document.addEventListener("selectionchange", selectionChanged);
  }

  chips.add(chip);
  markChosen([chip]);

  return () => {
    release(chip);
    chips.delete(chip);

    if (chips.size > 0) return;
    watched.delete(document);
    document.removeEventListener("selectionchange", selectionChanged);
  };
}
