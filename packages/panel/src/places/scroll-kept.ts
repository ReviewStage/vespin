import { type KeptScrollName, ScrollPlace, type ScrollPlaces } from "@repo/ui";
import type { HistoryLocation, RouterHistory } from "@tanstack/react-router";

const ENTRIES_KEPT = 50;

type EntryPlaces = Map<
  KeptScrollName,
  Map<string | undefined, Map<string | undefined, ScrollPlace>>
>;

function entryKeyOf({ state, href }: HistoryLocation): string {
  return state.__TSR_key ?? href;
}

function sameIndex(one: HistoryLocation, other: HistoryLocation): boolean {
  return one.state.__TSR_index === other.state.__TSR_index;
}

export class DocumentPlaces implements ScrollPlaces {
  readonly #entries = new Map<string, EntryPlaces>();
  readonly #listeners = new Set<() => void>();
  readonly #history: RouterHistory;
  #placedAt: HistoryLocation | undefined;

  constructor(history: RouterHistory) {
    this.#history = history;
  }

  #entryHere(): EntryPlaces {
    this.#placedAt = this.#history.location;
    const entry = entryKeyOf(this.#placedAt);
    const places: EntryPlaces = this.#entries.get(entry) ?? new Map();
    this.#entries.delete(entry);
    this.#entries.set(entry, places);

    for (const gone of [...this.#entries.keys()].slice(0, -ENTRIES_KEPT)) {
      this.#entries.delete(gone);
    }

    return places;
  }

  #carry(left: HistoryLocation, standing: HistoryLocation): void {
    const leftKey = entryKeyOf(left);
    const standingKey = entryKeyOf(standing);
    const places = this.#entries.get(leftKey);

    if (!sameIndex(left, standing) || places === undefined || leftKey === standingKey) return;
    this.#entries.delete(leftKey);
    this.#entries.set(standingKey, places);
  }

  #settle(left: HistoryLocation, standing: HistoryLocation): void {
    const leftKey = entryKeyOf(left);

    if (leftKey === entryKeyOf(standing)) return;

    for (const named of this.#entries.get(leftKey)?.values() ?? []) {
      for (const parts of named.values()) {
        for (const place of parts.values()) place.settled = true;
      }
    }
  }

  follow(rendered: (heard: () => void) => () => void): () => void {
    let standing = this.#history.location;

    if (this.#placedAt !== undefined) this.#carry(this.#placedAt, standing);

    const stopHistory = this.#history.subscribe(() => {
      const left = standing;
      standing = this.#history.location;
      this.#carry(left, standing);
      this.#settle(left, standing);
    });

    const stopRendered = rendered(() => {
      for (const heard of [...this.#listeners]) heard();
    });

    return () => {
      stopHistory();
      stopRendered();
    };
  }

  entry(): string {
    return entryKeyOf(this.#history.location);
  }

  listen(heard: () => void): () => void {
    this.#listeners.add(heard);

    return () => {
      this.#listeners.delete(heard);
    };
  }

  here(name: KeptScrollName, document: string | undefined, part: string | undefined): ScrollPlace {
    const entry = this.#entryHere();

    const named =
      entry.get(name) ?? new Map<string | undefined, Map<string | undefined, ScrollPlace>>();

    entry.set(name, named);
    const parts = named.get(document) ?? new Map<string | undefined, ScrollPlace>();
    named.set(document, parts);
    const kept = parts.get(part);

    if (kept !== undefined) return kept;
    const place = new ScrollPlace();
    parts.set(part, place);

    return place;
  }
}
