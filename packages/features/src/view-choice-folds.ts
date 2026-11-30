/**
 * view-choice-folds.ts -- a press on a list of folds (a group folded, a section folded, a task opened), one id folded in or out, laid over the list as it stands.
 */

/** One id folded in or out of a list of folds: a group folded, a section folded, a task opened. */
export interface FoldPress<Id> {
  readonly id: Id;
  readonly on: boolean;
}

/** `ids` with each press laid over it in turn: an id pressed on stands last, one pressed off is gone. */
export function foldsPressed<Id>(
  ids: readonly Id[],
  presses: readonly FoldPress<Id>[],
): readonly Id[] {
  return presses.reduce<readonly Id[]>((folds, { id, on }) => {
    const without = folds.filter((each) => each !== id);

    return on ? [...without, id] : without;
  }, ids);
}
