export const LAUNCHED_AT = Date.now();

const MINUTE_MS = 60_000;

export function ago(minutes: number): number {
  return LAUNCHED_AT - Math.round(minutes * MINUTE_MS);
}

export function hoursAgo(hours: number): number {
  return ago(hours * 60);
}

export function daysAgo(days: number): number {
  return ago(days * 24 * 60);
}

export function secondsAgo(seconds: number): number {
  return LAUNCHED_AT - Math.round(seconds * 1000);
}
