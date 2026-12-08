export interface Closable {
  readonly close: () => Promise<void>;
}

export interface EarlyOpenings<Database extends Closable> {
  readonly taken: (place: string) => Promise<Database> | undefined;
  readonly forgone: (kept?: ReadonlySet<string>) => Promise<void>;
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

  for (const place of places) {
    const opening = open(place);
    opening.catch(() => undefined);
    openings.set(place, opening);
  }

  return {
    taken: (place) => {
      const opening = openings.get(place);
      openings.delete(place);

      return opening;
    },
    forgone: async (kept = new Set()) => {
      const unwanted = [...openings].filter(([place]) => !kept.has(place));

      for (const [place] of unwanted) openings.delete(place);
      await Promise.all(unwanted.map(([, opening]) => closedOnceOpen(opening)));
    },
  };
}
