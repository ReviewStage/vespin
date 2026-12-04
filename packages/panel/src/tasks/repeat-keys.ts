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
