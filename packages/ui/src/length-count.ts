const COUNTER_FROM = 0.8;

export function lengthCountShown(length: number, limit: number): boolean {
  return length >= limit * COUNTER_FROM;
}
