export function seriesHasNoData(totals: readonly number[]): boolean {
  return totals.every((total) => total === 0);
}

export function partialDayKey(
  daily: readonly { day: string }[],
  generatedAt: number,
  today: string = new Date(generatedAt).toISOString().slice(0, 10),
): string | undefined {
  const last = daily.at(-1);

  if (last === undefined) return undefined;

  return last.day === today ? last.day : undefined;
}
