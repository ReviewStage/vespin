// held-selection-model.ts -- what a controlled picker shows once a tap picked: the pick, held while the caller's value still stands where it stood at the tap.

/** A value a tap picked, and the caller's value as it stood when the tap landed. */
export interface HeldPick<Value> {
  readonly picked: Value;
  readonly from: Value;
}

/**
 * `held` while the caller's `chosen` still stands where it stood at the tap,
 * else none. Note that the pick is let go once the caller's value moves at
 * all, to the pick or anywhere else, because the caller has then answered
 * it: a value that moves back later, such as a refused write's, is the
 * caller's to draw.
 */
export function heldPickStanding<Value>(
  held: HeldPick<Value> | null,
  chosen: Value,
): HeldPick<Value> | null {
  return held !== null && Object.is(held.from, chosen) ? held : null;
}
