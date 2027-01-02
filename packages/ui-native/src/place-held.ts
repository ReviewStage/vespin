const ROWS_STAY_MOUNTED = {
  maintainVisibleContentPosition: { minIndexForVisible: 0 },
} as const;

const PLACE_HELD = {
  maintainVisibleContentPosition: { disabled: false },
  overrideProps: ROWS_STAY_MOUNTED,
} as const;

const PLACE_FREE = {
  maintainVisibleContentPosition: { disabled: true },
  overrideProps: ROWS_STAY_MOUNTED,
} as const;

export function feedPlaceHeld(holds: boolean) {
  return holds ? PLACE_HELD : PLACE_FREE;
}
