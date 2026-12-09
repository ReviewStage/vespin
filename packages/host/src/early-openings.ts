export interface Closable {
  readonly close: () => Promise<void>;
}

export interface EarlyOpenings<Database extends Closable> {
  readonly taken: (place: string) => Promise<Database> | undefined;
  readonly forgone: (kept?: ReadonlySet<string>) => Promise<void>;
  readonly closed: (place: string) => Promise<void>;
}

async function closedOnceOpen(opening: Promise<Closable>): Promise<void> {
  const database = await opening.catch(() => undefined);

  await database?.close().catch(() => undefined);
}

export function earlyOpenings<Database extends Closable>(
  places: readonly string[],
  open: (place: string) => Promise<Database>,
): EarlyOpenings<Database> {
  const openings = new Map<string, Promise<Database>>();
  const closing = new Map<string, Promise<void>>();

  for (const place of places) {
    const opening = open(place);
    opening.catch(() => undefined);
    openings.set(place, opening);
  }

  const closeOf = (place: string): Promise<void> => {
    const opening = openings.get(place);

    if (opening === undefined) return closing.get(place) ?? Promise.resolve();
    openings.delete(place);
    const closed = closedOnceOpen(opening);
    closing.set(place, closed);
    void closed.then(() => closing.delete(place));

    return closed;
  };

  return {
    taken: (place) => {
      const opening = openings.get(place);
      openings.delete(place);

      return opening;
    },
    forgone: async (kept = new Set()) => {
      for (const place of [...openings.keys()]) if (!kept.has(place)) closeOf(place);

      await Promise.all(closing.values());
    },
    closed: closeOf,
  };
}
