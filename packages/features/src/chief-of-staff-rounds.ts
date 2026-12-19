import { Cron, DateTime, Duration, Option, Result, Schema } from "effect";

export const ROUNDS_MODE = {
  OFF: "off",
  MORNINGS: "mornings",
  DYNAMIC: "dynamic",
} as const;

export type RoundsMode = (typeof ROUNDS_MODE)[keyof typeof ROUNDS_MODE];

export const isRoundsMode = Schema.is(Schema.Literals(Object.values(ROUNDS_MODE)));

const ROUNDS_CADENCE = {
  MORNING_CRON: "0 8 * * 1-5",
  DAY_STARTS: Duration.hours(8),
  DAY_ENDS: Duration.hours(19),
  ACTIVE_EVERY: Duration.minutes(105),
  QUIET_EVERY: Duration.minutes(210),
  QUIET_ROUNDS_TO_MORNING: 2,
  ROUNDS_A_DAY: 8,
  FALLBACK_ZONE: "UTC",
} as const;

export interface RoundsClock {
  readonly now: number;
  readonly timeZone: string;
  readonly mode: RoundsMode;
  readonly pausedUntil: number | undefined;
  readonly quietStreak: number;
  readonly roundsToday: number;
  readonly moving: boolean;
}

const WEEKDAY = { MONDAY: 1, FRIDAY: 5 } as const;

const zoneOf = (timeZone: string): DateTime.TimeZone.Named =>
  Option.getOrElse(DateTime.zoneMakeNamed(timeZone), () =>
    DateTime.zoneMakeNamedUnsafe(ROUNDS_CADENCE.FALLBACK_ZONE),
  );

const localParts = (at: number, zone: DateTime.TimeZone.Named) =>
  DateTime.toParts(DateTime.makeZonedUnsafe(at, { timeZone: zone }));

const morningCron = (zone: DateTime.TimeZone.Named) =>
  Result.getOrThrow(Cron.parse(ROUNDS_CADENCE.MORNING_CRON, zone));

function morningFrom(at: number, zone: DateTime.TimeZone.Named): number {
  return Cron.next(morningCron(zone), at - 1).getTime();
}

function inWorkingHours(at: number, zone: DateTime.TimeZone.Named): boolean {
  const parts = localParts(at, zone);

  const sinceMidnight = Duration.toMillis(
    [
      Duration.minutes(parts.minute),
      Duration.seconds(parts.second),
      Duration.millis(parts.millisecond),
    ].reduce(Duration.sum, Duration.hours(parts.hour)),
  );

  return (
    parts.weekDay >= WEEKDAY.MONDAY &&
    parts.weekDay <= WEEKDAY.FRIDAY &&
    sinceMidnight >= Duration.toMillis(ROUNDS_CADENCE.DAY_STARTS) &&
    sinceMidnight <= Duration.toMillis(ROUNDS_CADENCE.DAY_ENDS)
  );
}

function roundGap(clock: RoundsClock): Option.Option<Duration.Duration> {
  if (clock.roundsToday >= ROUNDS_CADENCE.ROUNDS_A_DAY) return Option.none();

  if (clock.quietStreak >= ROUNDS_CADENCE.QUIET_ROUNDS_TO_MORNING) return Option.none();

  if (clock.quietStreak === 0 && clock.moving) return Option.some(ROUNDS_CADENCE.ACTIVE_EVERY);

  return Option.some(ROUNDS_CADENCE.QUIET_EVERY);
}

export function roundsDayOf(at: number, timeZone: string): string {
  const parts = localParts(at, zoneOf(timeZone));

  return [
    String(parts.year).padStart(4, "0"),
    String(parts.month).padStart(2, "0"),
    String(parts.day).padStart(2, "0"),
  ].join("-");
}

export function isMorningRoundAt(at: number, timeZone: string): boolean {
  return Cron.match(morningCron(zoneOf(timeZone)), at);
}

export function nextRoundAt(clock: RoundsClock): Option.Option<number> {
  if (clock.mode === ROUNDS_MODE.OFF) return Option.none();
  const zone = zoneOf(clock.timeZone);
  const paused = clock.pausedUntil !== undefined && clock.pausedUntil > clock.now;
  const morningAfter = clock.roundsToday > 0 ? clock.now + 1 : clock.now;
  const morning = morningFrom(paused ? (clock.pausedUntil ?? clock.now) : morningAfter, zone);

  if (paused || clock.mode === ROUNDS_MODE.MORNINGS) return Option.some(morning);
  const gap = roundGap(clock);

  if (Option.isNone(gap)) return Option.some(morning);
  const due = clock.now + Duration.toMillis(gap.value);

  return Option.some(inWorkingHours(due, zone) ? Math.min(due, morning) : morning);
}

export function roundsPausedUntilTomorrow(now: number, timeZone: string): number {
  const zone = zoneOf(timeZone);
  const today = DateTime.startOf(DateTime.makeZonedUnsafe(now, { timeZone: zone }), "day");

  return morningFrom(DateTime.toEpochMillis(DateTime.add(today, { days: 1 })), zone);
}
