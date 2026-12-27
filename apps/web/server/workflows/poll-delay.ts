export function pollDelay(poll: number): number {
  return Math.min(30, 5 + 5 * poll) * 1000;
}
