import { ScrollPlace, type ScrollPlaces } from "@repo/ui";
import type { RouterHistory } from "@tanstack/react-router";

const ENTRIES_KEPT = 50;

export const PANEL_SCROLL = {
  DESCRIPTION: "description",
  OUTLINE: "description-outline",
  INBOX_FEED: "inbox-feed",
  VERSION_LOG: "version-log",
  VERSION_SECTIONS: "version-sections",
  VERSION_DOCUMENT: "version-document",
} as const;

type EntryPlaces = Map<string, Map<string | undefined, ScrollPlace>>;

export class DocumentPlaces implements ScrollPlaces {
  readonly #entries = new Map<string, EntryPlaces>();
  readonly #history: RouterHistory;

  constructor(history: RouterHistory) {
    this.#history = history;
  }

  #entryHere(): EntryPlaces {
    const { state, href } = this.#history.location;
    const entry = state.__TSR_key ?? href;
    const places: EntryPlaces = this.#entries.get(entry) ?? new Map();
    this.#entries.delete(entry);
    this.#entries.set(entry, places);

    for (const gone of [...this.#entries.keys()].slice(0, -ENTRIES_KEPT)) {
      this.#entries.delete(gone);
    }

    return places;
  }

  here(name: string, document: string | undefined, first: () => number): ScrollPlace {
    const entry = this.#entryHere();
    const named = entry.get(name) ?? new Map<string | undefined, ScrollPlace>();
    entry.set(name, named);
    const kept = named.get(document);

    if (kept !== undefined) return kept;
    const place = new ScrollPlace();
    place.top = first();
    named.set(document, place);

    return place;
  }
}
