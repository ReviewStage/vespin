const LIVED_IN_VARIANT_PARAMETER = "variant";

const WHOLE_NUMBER = /^\d+$/u;

function livedInVariantOf(search: string): number {
  const named = new URLSearchParams(search).get(LIVED_IN_VARIANT_PARAMETER) ?? "";
  const variant = WHOLE_NUMBER.test(named) ? Number(named) : 0;

  return Number.isSafeInteger(variant) ? variant : 0;
}

function searchOfPage(): string {
  return typeof location === "undefined" ? "" : location.search;
}

export const LIVED_IN_VARIANT = livedInVariantOf(searchOfPage());

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function seededShuffle<Item>(items: readonly Item[], seed: number): readonly Item[] {
  const random = seededRandom(seed);
  const shuffled = [...items];

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    const held = shuffled[index];
    const swapped = shuffled[other];

    if (held === undefined || swapped === undefined) continue;
    shuffled[index] = swapped;
    shuffled[other] = held;
  }

  return shuffled;
}
