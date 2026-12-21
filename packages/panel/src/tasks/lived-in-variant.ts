const LIVED_IN_VARIANT_PARAMETER = "variant";

const LIVED_IN_SCENARIO_PARAMETER = "scenario";

const WHOLE_NUMBER = /^\d+$/u;

export const LIVED_IN_SCENARIO = {
  LAUNCH_REORDER: "launch-reorder",
  TIP_CLIPS: "tip-clips",
  SETUP_CARDS: "setup-cards",
  SETUP_CARDS_LIVE: "setup-cards-live",
} as const;

export type LivedInScenarioName = (typeof LIVED_IN_SCENARIO)[keyof typeof LIVED_IN_SCENARIO];

const DEFAULT_LIVED_IN_SCENARIO: LivedInScenarioName = LIVED_IN_SCENARIO.LAUNCH_REORDER;

export function livedInScenarioNamed(
  named: string | null | undefined,
): LivedInScenarioName | undefined {
  return Object.values(LIVED_IN_SCENARIO).find((scenario) => scenario === named);
}

function livedInVariantOf(search: string): number | undefined {
  const named = new URLSearchParams(search).get(LIVED_IN_VARIANT_PARAMETER) ?? "";

  if (!WHOLE_NUMBER.test(named)) return undefined;
  const variant = Number(named);

  return Number.isSafeInteger(variant) ? variant : undefined;
}

function searchOfPage(): string {
  return typeof location === "undefined" ? "" : location.search;
}

export const LIVED_IN_SCENARIO_NAME: LivedInScenarioName =
  livedInScenarioNamed(new URLSearchParams(searchOfPage()).get(LIVED_IN_SCENARIO_PARAMETER)) ??
  DEFAULT_LIVED_IN_SCENARIO;

export const LIVED_IN_VARIANT: number | undefined = livedInVariantOf(searchOfPage());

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
