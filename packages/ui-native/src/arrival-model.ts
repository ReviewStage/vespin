export function arrivalValue(value: number, empty: number, first: number | undefined): number {
  if (first === undefined) return value;

  if (value === first) return empty;

  if (value === empty) return first;

  return value;
}
