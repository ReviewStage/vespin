/**
 * new-above-model.ts -- which rows of a list moved up past others while the reader stood away from its top, which its "↑ N new" counts beside the rows new to it.
 *
 * A list read from its top lists its newest rows first, so a row that comes
 * alive again, such as a thread a reply lands on or one whose reminder came
 * due, moves up to its top with the key it had. The rows new to the list
 * are told by their keys alone; a row moved up is told by its order: the
 * rows that kept their order among those listed before and after are the
 * longest run that did, and each other row that now stands higher than it
 * stood moved up. Where two runs are as long, the one standing lower is
 * kept, so a row that swapped places with the one under it reads as moved
 * up rather than the other as moved down, since a list read from its top
 * moves a row only to its top.
 *
 * It reads no DOM and no React, so the panel and the iPhone count alike.
 */

/**
 * The keys of `after` that moved up past others since `before`, among the
 * keys both list; a key new to `after`, one gone from it, and one moved
 * down are none of them.
 */
export function movedUp(before: readonly string[], after: readonly string[]): ReadonlySet<string> {
  const listed = new Set(after);

  // Each key both list, by where it stood among them.
  const was = new Map<string, number>();

  for (const key of before) if (listed.has(key)) was.set(key, was.size);

  const kept = after.filter((key) => was.has(key));
  const ranks = kept.map((key) => was.get(key) ?? 0);

  // The longest run of ranks rising in the new order, by patience: each pile's top is the least rank a run of its length ends on, so a run reaching a later, lower rank replaces an earlier one.
  const tops: number[] = [];
  const back: number[] = [];

  ranks.forEach((rank, at) => {
    let low = 0;
    let high = tops.length;

    while (low < high) {
      const middle = (low + high) >> 1;

      if ((ranks[tops[middle] ?? 0] ?? 0) < rank) low = middle + 1;
      else high = middle;
    }

    back[at] = low > 0 ? (tops[low - 1] ?? -1) : -1;
    tops[low] = at;
  });

  const run = new Set<number>();

  for (let at = tops.at(-1) ?? -1; at >= 0; at = back[at] ?? -1) run.add(at);

  return new Set(kept.filter((key, at) => !run.has(at) && at < (was.get(key) ?? 0)));
}

/** The rows a list held as the reader left its top, and those of them rising then. */
export interface HeldRows {
  readonly keys: ReadonlySet<string>;
  readonly rising: ReadonlySet<string>;
}

/** What a list counts as landed above the reader: every row counted, and those of them counted only as they joined `rising`. */
export interface NewAboveCount {
  readonly counted: ReadonlySet<string>;
  readonly risen: ReadonlySet<string>;
}

/** Nothing counted. */
export const NO_NEW_ABOVE: NewAboveCount = { counted: new Set(), risen: new Set() };

/**
 * The count after a change of the list's rows, from the count before it
 * (`was`) and the rows it held as the reader left its top (`held`). A row
 * drawn (`shown`, every row of `keys` where none is handed) counts where the
 * list did not hold it, where it moved up past others since (`movedUp`), or
 * where it joined `rising` since, wherever the order stands it, such as a
 * task coming into Home's Unread. A row counted stays counted while the list
 * draws it, but one counted only as it joined `rising` goes once it lands no
 * way at all, as a task taken back out of Unread by a refused mark. The same
 * count comes back where nothing changed.
 */
export function newAboveCounted(input: {
  readonly was: NewAboveCount;
  readonly held: HeldRows;
  readonly keys: readonly string[];
  readonly shown: readonly string[] | undefined;
  readonly rising: readonly string[];
}): NewAboveCount {
  const { was, held, keys } = input;
  const drawn = new Set(input.shown ?? keys);
  const listed = new Set(keys.filter((key) => drawn.has(key)));
  const moved = movedUp([...held.keys], keys);
  const rose = new Set(input.rising.filter((key) => !held.rising.has(key)));

  const landed = keys.filter(
    (key) => (!held.keys.has(key) || moved.has(key) || rose.has(key)) && drawn.has(key),
  );

  // A row counted only as it rose goes once it lands no way at all; every other row counted stays while the list draws it.
  const still = new Set(landed);

  // Note that a row counted before for a reason of its own stays out of `risen`, so leaving `rising` never takes it from the count.
  const risen = new Set(
    landed.filter(
      (key) =>
        held.keys.has(key) && !moved.has(key) && !(was.counted.has(key) && !was.risen.has(key)),
    ),
  );

  const kept = [...was.counted].filter(
    (key) => listed.has(key) && !(was.risen.has(key) && !still.has(key)),
  );

  const added = landed.filter((key) => !was.counted.has(key));

  const counted =
    added.length === 0 && kept.length === was.counted.size
      ? was.counted
      : new Set([...kept, ...added]);

  const sameRisen = risen.size === was.risen.size && [...risen].every((key) => was.risen.has(key));

  return counted === was.counted && sameRisen
    ? was
    : { counted, risen: sameRisen ? was.risen : risen };
}
