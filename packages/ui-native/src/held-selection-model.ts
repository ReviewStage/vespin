export interface HeldPick<Value> {
  readonly picked: Value;
  readonly from: Value;
}

export function heldPickStanding<Value>(
  held: HeldPick<Value> | null,
  chosen: Value,
): HeldPick<Value> | null {
  return held !== null && Object.is(held.from, chosen) ? held : null;
}
