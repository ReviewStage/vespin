/**
 * repeat-keys.ts -- React keys for rows of live data, from what names each row and not where it stands.
 *
 * A row keyed by its place in a list that moves, as PR checks and chapters
 * do while they are read again, hands one row's state (an open card, a hover)
 * to its neighbor. A row is keyed by its own words instead, and two rows that
 * share them (matrix jobs, two chapters a model titled alike) tell each other
 * apart by how many stood before them with the same words, which holds still
 * while the rows around them come and go.
 */

/** The key of each of `items`: the words `identity` names it by, and which of the items sharing them it is. */
export function repeatKeys<Item>(
  items: readonly Item[],
  identity: (item: Item) => readonly (string | null)[],
): readonly string[] {
  const seen = new Map<string, number>();

  return items.map((item) => {
    const words = JSON.stringify(identity(item));
    const before = seen.get(words) ?? 0;
    seen.set(words, before + 1);

    return `${words}#${before}`;
  });
}
