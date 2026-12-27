export const GRID_TILES = 4;

const GRID_COLUMNS = 2;

export interface MediaGrid<Item> {
  readonly tiles: readonly Item[];
  readonly behind: readonly Item[];
}

export function mediaGrid<Item>(items: readonly Item[]): MediaGrid<Item> {
  return { tiles: items.slice(0, GRID_TILES), behind: items.slice(GRID_TILES) };
}

export function gridRows<Item>(tiles: readonly Item[]): readonly (readonly Item[])[] {
  return Array.from({ length: Math.ceil(tiles.length / GRID_COLUMNS) }, (_, row) =>
    tiles.slice(row * GRID_COLUMNS, (row + 1) * GRID_COLUMNS),
  );
}

export function mediaRuns<Item>(
  items: readonly Item[],
  joins: (item: Item) => boolean,
): readonly (readonly Item[])[] {
  const runs: Item[][] = [];
  let open: Item[] | undefined;

  for (const item of items) {
    if (!joins(item)) {
      runs.push([item]);
      open = undefined;
    } else if (open === undefined) {
      open = [item];
      runs.push(open);
    } else {
      open.push(item);
    }
  }

  return runs;
}

export function tileHeard(name: string, caption: string | undefined, more: number): string {
  return [
    name,
    caption === undefined || caption === "" || caption === name ? undefined : caption,
    more === 0 ? undefined : `${more} more`,
  ]
    .filter((part) => part !== undefined)
    .join(", ");
}

interface Placed {
  readonly place: { readonly x: number; readonly y: number };
  readonly behind: number;
}

export function byReadingOrder(a: Placed, b: Placed): number {
  return a.place.y - b.place.y || a.place.x - b.place.x || a.behind - b.behind;
}
