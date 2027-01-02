const PAST_EVERY_CHILD = 1_000_000;

const PLACE_HELD = {
  maintainVisibleContentPosition: { disabled: false },
  overrideProps: { maintainVisibleContentPosition: { minIndexForVisible: 0 } },
} as const;

const PLACE_FREE = {
  maintainVisibleContentPosition: { disabled: true },
  overrideProps: { maintainVisibleContentPosition: { minIndexForVisible: PAST_EVERY_CHILD } },
} as const;

export function feedPlaceHeld(holds: boolean) {
  return holds ? PLACE_HELD : PLACE_FREE;
}
