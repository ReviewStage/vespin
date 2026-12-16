export function firstArrival(
  first: number | undefined,
  value: number,
  empty: number,
): number | undefined {
  return first ?? (value === empty ? undefined : value);
}

export function arrivalValue(value: number, empty: number, first: number | undefined): number {
  if (first === undefined) return value;

  if (value === first) return empty;

  if (value === empty) return first;

  return value;
}
