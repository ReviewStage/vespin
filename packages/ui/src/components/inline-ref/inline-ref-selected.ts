export const LINE_MARK_CLASS = "ui-inline-ref-line";

const RISE = "--ui-inline-ref-rise";

const DROP = "--ui-inline-ref-drop";

const watched = new Map<Document, Set<HTMLElement>>();

function reachLine(chip: HTMLElement): void {
  const mark = chip.querySelector(`:scope > .${LINE_MARK_CLASS}`);
  const [box] = chip.getClientRects();

  if (mark === null || box === undefined) return;
  const line = mark.getBoundingClientRect();
  const style = getComputedStyle(chip);

  const top =
    box.top + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.borderTopWidth);

  const bottom =
    box.bottom -
    Number.parseFloat(style.paddingBottom) -
    Number.parseFloat(style.borderBottomWidth);

  chip.style.setProperty(RISE, `${Math.max(0, top - line.top)}px`);
  chip.style.setProperty(DROP, `${Math.max(0, line.bottom - bottom)}px`);
}

function markChosen(document: Document): void {
  const chips = watched.get(document);

  if (chips === undefined) return;
  const selection = document.getSelection();

  for (const chip of chips) {
    const chosen =
      selection !== null && !selection.isCollapsed && selection.containsNode(chip, false);

    if (chosen === (chip.dataset.selected !== undefined)) continue;

    if (chosen) {
      reachLine(chip);
      chip.dataset.selected = "";
    } else {
      delete chip.dataset.selected;
      chip.style.removeProperty(RISE);
      chip.style.removeProperty(DROP);
    }
  }
}

function selectionChanged(event: Event): void {
  if (event.currentTarget instanceof Document) markChosen(event.currentTarget);
}

export function watchSelected(chip: HTMLElement): () => void {
  const document = chip.ownerDocument;
  const chips = watched.get(document) ?? new Set<HTMLElement>();

  if (chips.size === 0) {
    watched.set(document, chips);
    document.addEventListener("selectionchange", selectionChanged);
  }

  chips.add(chip);

  return () => {
    chips.delete(chip);

    if (chips.size > 0) return;
    watched.delete(document);
    document.removeEventListener("selectionchange", selectionChanged);
  };
}
