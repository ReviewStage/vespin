import { ScrollPlace, type ScrollPlaces } from "@repo/ui";
import type { RouterHistory } from "@tanstack/react-router";

const ENTRIES_KEPT = 50;

export class DocumentPlaces implements ScrollPlaces {
  readonly #entries = new Map<string, Map<string, ScrollPlace>>();
  readonly #history: RouterHistory;

  constructor(history: RouterHistory) {
    this.#history = history;
  }

  here(name: string, first: () => number): ScrollPlace {
    const { state, href } = this.#history.location;
    const entry = state.__TSR_key ?? href;
    const places = this.#entries.get(entry) ?? new Map<string, ScrollPlace>();
    this.#entries.delete(entry);
    this.#entries.set(entry, places);

    for (const gone of [...this.#entries.keys()].slice(0, -ENTRIES_KEPT)) {
      this.#entries.delete(gone);
    }

    const kept = places.get(name);

    if (kept !== undefined) return kept;
    const place = new ScrollPlace();
    place.top = first();
    places.set(name, place);

    return place;
  }
}
