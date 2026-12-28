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

export function tileHeard(name: string, caption: string | undefined): string {
  return caption === undefined || caption === "" || caption === name ? name : `${name}, ${caption}`;
}
