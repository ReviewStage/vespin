export function rowDroppedAt(from: number, destination: number): number {
  return destination > from ? destination - 1 : destination;
}
