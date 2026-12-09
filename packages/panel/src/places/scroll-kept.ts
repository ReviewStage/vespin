import type { RouterHistory } from "@tanstack/react-router";
import { createContext, type RefObject, use, useLayoutEffect, useMemo } from "react";

const ENTRIES_KEPT = 50;

export class ScrollPlace {
  top = 0;
}

export class DocumentPlaces {
  readonly #entries = new Map<string, Map<string, ScrollPlace>>();
  readonly #history: RouterHistory;

  constructor(history: RouterHistory) {
    this.#history = history;
  }

  here(documentId: string): ScrollPlace {
    const { state, href } = this.#history.location;
    const entry = state.__TSR_key ?? href;
    const places = this.#entries.get(entry) ?? new Map<string, ScrollPlace>();
    this.#entries.delete(entry);
    this.#entries.set(entry, places);

    for (const gone of [...this.#entries.keys()].slice(0, -ENTRIES_KEPT)) {
      this.#entries.delete(gone);
    }

    const place = places.get(documentId) ?? new ScrollPlace();
    places.set(documentId, place);

    return place;
  }
}

export const DocumentPlacesContext = createContext<DocumentPlaces | undefined>(undefined);

function holdPlace(box: HTMLElement, placeNow: () => ScrollPlace): () => void {
  const asked = placeNow().top;
  let held = asked > 0;
  let ours = box.scrollTop;
  const growth = new ResizeObserver(() => land());

  const letGo = () => {
    held = false;
    growth.disconnect();
  };

  const land = () => {
    if (!held) return;
    box.scrollTop = asked;
    ours = box.scrollTop;

    if (ours >= asked - 1) letGo();
  };

  const keep = () => {
    if (held && box.scrollTop === ours) return;
    letGo();
    placeNow().top = box.scrollTop;
  };

  const content = box.firstElementChild;

  if (held && content !== null) growth.observe(content);
  box.addEventListener("scroll", keep, { passive: true });

  return () => {
    growth.disconnect();
    box.removeEventListener("scroll", keep);
  };
}

export function useScrollKept(
  scroller: RefObject<HTMLElement | null>,
  placeNow: (() => ScrollPlace) | undefined,
): void {
  useLayoutEffect(() => {
    const box = scroller.current;

    if (box === null || placeNow === undefined) return undefined;

    return holdPlace(box, placeNow);
  }, [scroller, placeNow]);
}

export function useDocumentScrollKept(
  scroller: RefObject<HTMLElement | null>,
  documentId: string,
): void {
  const places = use(DocumentPlacesContext);

  const placeNow = useMemo(
    () => (places === undefined ? undefined : () => places.here(documentId)),
    [places, documentId],
  );

  useScrollKept(scroller, placeNow);
}
