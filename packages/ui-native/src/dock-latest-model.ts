export interface Latest {
  readonly onPress: () => void;
  readonly count: number;
}

interface LatestSeats {
  readonly inRow: Latest | undefined;
  readonly afloat: Latest | undefined;
}

export function latestSeats(latest: Latest | undefined, rowStands: boolean): LatestSeats {
  const joinsRow = rowStands && latest?.count === 0;

  return joinsRow ? { inRow: latest, afloat: undefined } : { inRow: undefined, afloat: latest };
}
