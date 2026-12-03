const SWITCHER_CARDS = 5;

export type SwitcherState<Card> =
  | { readonly held: false }
  | {
      readonly held: true;
      readonly cards: readonly Card[];
      readonly here: boolean;
      readonly chosen: number;
      readonly shown: boolean;
    };

export const SWITCHER_LET_GO = { held: false } as const satisfies SwitcherState<never>;

export const SWITCH_STEP = {
  ON: 1,
  BACK: -1,
} as const;

export type SwitchStep = (typeof SWITCH_STEP)[keyof typeof SWITCH_STEP];

function wrapped(at: number, count: number): number {
  return ((at % count) + count) % count;
}

export function switcherPressed<Card>(
  state: SwitcherState<Card>,
  input: {
    readonly screens: readonly Card[];
    readonly here: boolean;
    readonly step: SwitchStep;
  },
): SwitcherState<Card> {
  if (state.held) {
    return {
      ...state,
      chosen: wrapped(state.chosen + input.step, state.cards.length),
      shown: true,
    };
  }

  const cards = input.screens.slice(0, SWITCHER_CARDS);
  const here = input.here && cards.length > 0;

  if (cards.length < (here ? 2 : 1)) return state;
  const after = here ? 1 : 0;
  const chosen = input.step === SWITCH_STEP.ON ? after : cards.length - 1;

  return { held: true, cards, here, chosen, shown: false };
}

export function switcherShown<Card>(state: SwitcherState<Card>): SwitcherState<Card> {
  return state.held ? { ...state, shown: true } : state;
}

export function switcherChose<Card>(state: SwitcherState<Card>, at: number): SwitcherState<Card> {
  if (!state.held || at < 0 || at >= state.cards.length) return state;

  return { ...state, chosen: at };
}

export function switcherTarget<Card>(state: SwitcherState<Card>): Card | undefined {
  if (!state.held || (state.here && state.chosen === 0)) return undefined;

  return state.cards[state.chosen];
}
