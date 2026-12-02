import { ago, daysAgo, LAUNCHED_AT } from "./clock";

const FIXTURE_NEWEST = Date.parse("2026-10-07T16:44:00Z");

const NEWEST_LANDS = LAUNCHED_AT - 2 * 60_000;

const TIME_KEYS: ReadonlySet<string> = new Set([
  "createdAt",
  "updatedAt",
  "startedAt",
  "finishedAt",
  "runStartedAt",
  "shownAt",
  "at",
  "pinnedAt",
  "archivedAt",
  "measuredAt",
]);

function moved(key: string, value: number): number {
  if (value < 1_000_000_000_000) return key === "createdAt" || value <= 1 ? daysAgo(1) : ago(3);
  return value - FIXTURE_NEWEST + NEWEST_LANDS;
}

export function rebased<Value>(value: Value): Value {
  return walk(value, undefined) as Value;
}

function walk(value: unknown, key: string | undefined): unknown {
  if (typeof value === "number")
    return key !== undefined && TIME_KEYS.has(key) ? moved(key, value) : value;
  if (Array.isArray(value)) return value.map((each) => walk(each, undefined));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([name, each]) => [name, walk(each, name)]),
    );
  }
  return value;
}
