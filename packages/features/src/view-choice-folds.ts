export interface FoldPress<Id> {
  readonly id: Id;
  readonly on: boolean;
}

export function foldsPressed<Id>(
  ids: readonly Id[],
  presses: readonly FoldPress<Id>[],
): readonly Id[] {
  return presses.reduce<readonly Id[]>((folds, { id, on }) => {
    const without = folds.filter((each) => each !== id);

    return on ? [...without, id] : without;
  }, ids);
}
