const SECOND_MS = 1_000;

const MINUTE_SECONDS = 60;

export function playheadText(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / SECOND_MS);

  return `${Math.floor(seconds / MINUTE_SECONDS)}:${String(seconds % MINUTE_SECONDS).padStart(2, "0")}`;
}
