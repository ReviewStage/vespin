import { ScrollPlace, type ScrollPlaces } from "@repo/ui";
import type { HistoryLocation, RouterHistory } from "@tanstack/react-router";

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

function entryKeyOf({ state, href }: HistoryLocation): string {
  return state.__TSR_key ?? href;
}

function sameIndex(one: HistoryLocation, other: HistoryLocation): boolean {
  return one.state.__TSR_index === other.state.__TSR_index;
}

export class DocumentPlaces implements ScrollPlaces {
  readonly #entries = new Map<string, EntryPlaces>();
  readonly #history: RouterHistory;

  constructor(history: RouterHistory) {
    this.#history = history;
  }

  #entryHere(): EntryPlaces {
    const entry = entryKeyOf(this.#history.location);
    const places: EntryPlaces = this.#entries.get(entry) ?? new Map();
    this.#entries.delete(entry);
    this.#entries.set(entry, places);

    for (const gone of [...this.#entries.keys()].slice(0, -ENTRIES_KEPT)) {
      this.#entries.delete(gone);
    }

    return places;
  }

  follow(): () => void {
    let standing = this.#history.location;

    return this.#history.subscribe(() => {
      const left = standing;
      standing = this.#history.location;
      const leftKey = entryKeyOf(left);
      const standingKey = entryKeyOf(standing);
      const places = this.#entries.get(leftKey);

      if (!sameIndex(left, standing) || places === undefined || leftKey === standingKey) return;
      this.#entries.delete(leftKey);
      this.#entries.set(standingKey, places);
    });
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
