import { DateTime, Option } from "effect";

export interface DayRange {
  readonly from: string;
  readonly to: string;
}

const DAY_MS = 86_400_000;

export function dayStart(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

export function dayOf(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

const OFFSET_POSTGRES_INVERTS = /^[+-]/;

export function namedZoneOrUtc(timeZone: string | undefined): DateTime.TimeZone.Named {
  return Option.fromUndefinedOr(timeZone).pipe(
    Option.flatMap(DateTime.zoneMakeNamed),
    Option.filter((zone) => !OFFSET_POSTGRES_INVERTS.test(zone.id)),
    Option.getOrElse(() => DateTime.zoneMakeNamedUnsafe("UTC")),
  );
}

export function dayIn(instant: Date, zone: DateTime.TimeZone.Named): string {
  return DateTime.formatIsoDate(DateTime.makeZonedUnsafe(instant, { timeZone: zone }));
}

export function dayStartIn(day: string, zone: DateTime.TimeZone.Named): Date {
  return DateTime.toDateUtc(
    DateTime.makeZonedUnsafe(dayStart(day), {
      timeZone: zone,
      adjustForTimeZone: true,
      disambiguation: "compatible",
    }),
  );
}

export function shiftedDay(day: string, count: number): string {
  return dayOf(new Date(dayStart(day).getTime() + count * DAY_MS));
}

export function rangeLength(range: DayRange): number {
  return Math.round((dayStart(range.to).getTime() - dayStart(range.from).getTime()) / DAY_MS) + 1;
}

export function rangeDays(range: DayRange): readonly string[] {
  return Array.from({ length: Math.max(0, rangeLength(range)) }, (_, at) =>
    shiftedDay(range.from, at),
  );
}

function orderedRange(a: string, b: string): DayRange {
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

export function cappedRange(range: DayRange, maxDays: number): DayRange {
  const ordered = orderedRange(range.from, range.to);
  const earliest = shiftedDay(ordered.to, 1 - maxDays);

  return ordered.from < earliest ? { from: earliest, to: ordered.to } : ordered;
}

export function steppedRange(range: DayRange, steps: number): DayRange {
  const length = rangeLength(range);

  return {
    from: shiftedDay(range.from, steps * length),
    to: shiftedDay(range.to, steps * length),
  };
}

export function lastDays(today: string, count: number): DayRange {
  return { from: shiftedDay(today, 1 - count), to: today };
}

export function monthRange(month: string): DayRange {
  const [year = 0, index = 1] = month.split("-").map(Number);

  return { from: `${month}-01`, to: dayOf(new Date(Date.UTC(year, index, 0))) };
}

export function rangeThrough(range: DayRange, day: string): DayRange {
  return range.to <= day ? range : { from: range.from, to: day };
}

export function previousMonth(month: string): string {
  const [year = 0, index = 1] = month.split("-").map(Number);

  return dayOf(new Date(Date.UTC(year, index - 2, 1))).slice(0, 7);
}

export function sameRange(a: DayRange, b: DayRange): boolean {
  return a.from === b.from && a.to === b.to;
}
