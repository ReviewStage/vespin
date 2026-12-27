import { Cron, DateTime, Option, Result } from "effect";

const RUNS_PER_DAY = {
  WINDOW_DAYS: 28,
  DAY_MS: 24 * 60 * 60_000,
  MINUTES_IN_HOUR: 60,
  HOURS_IN_DAY: 24,
} as const;

export const SCHEDULE_PRESET = {
  HOURLY: "0 * * * *",
  DAILY: "0 9 * * *",
  WEEKDAYS: "0 9 * * 1-5",
  WEEKLY: "0 9 * * 1",
} as const;

export const SCHEDULE_REFUSAL = {
  CRON: "cron",
  TIMEZONE: "timezone",
  AT: "at",
  PAST: "past",
} as const;

export type ScheduleRefusal = (typeof SCHEDULE_REFUSAL)[keyof typeof SCHEDULE_REFUSAL];

type Schedule =
  | { readonly cron: string; readonly timezone: string }
  | { readonly at: string; readonly timezone: string };

export const ONCE_AT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u;

const CRON_FIELDS = 5;

function readCron(cron: string, timezone: string): Result.Result<Cron.Cron, ScheduleRefusal> {
  if (cron.trim().split(/\s+/u).length !== CRON_FIELDS) {
    return Result.fail(SCHEDULE_REFUSAL.CRON);
  }

  const zone = DateTime.zoneMakeNamed(timezone);

  if (Option.isNone(zone)) return Result.fail(SCHEDULE_REFUSAL.TIMEZONE);
  const parsed = Cron.parse(cron, zone.value);

  return Result.isFailure(parsed)
    ? Result.fail(SCHEDULE_REFUSAL.CRON)
    : Result.succeed(parsed.success);
}

function readOnce(at: string, timezone: string): Result.Result<Date, ScheduleRefusal> {
  const spelled = ONCE_AT.exec(at);

  if (spelled === null) return Result.fail(SCHEDULE_REFUSAL.AT);
  const [year, month, day, hour, minute] = spelled.slice(1).map(Number);
  const wall = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day, hour, minute));

  if (
    wall.getUTCFullYear() !== year ||
    wall.getUTCMonth() + 1 !== month ||
    wall.getUTCDate() !== day ||
    wall.getUTCHours() !== hour ||
    wall.getUTCMinutes() !== minute
  ) {
    return Result.fail(SCHEDULE_REFUSAL.AT);
  }

  if (Option.isNone(DateTime.zoneMakeNamed(timezone))) {
    return Result.fail(SCHEDULE_REFUSAL.TIMEZONE);
  }

  const zoned = DateTime.makeZoned(wall, { timeZone: timezone, adjustForTimeZone: true });

  return Option.isSome(zoned)
    ? Result.succeed(new Date(DateTime.toEpochMillis(zoned.value)))
    : Result.fail(SCHEDULE_REFUSAL.AT);
}

export function onceInstant(schedule: {
  readonly at: string;
  readonly timezone: string;
}): Date | undefined {
  return Result.getOrUndefined(readOnce(schedule.at, schedule.timezone));
}

export function readSchedule(schedule: Schedule, from: Date): Result.Result<Date, ScheduleRefusal> {
  if ("at" in schedule) {
    return Result.flatMap(readOnce(schedule.at, schedule.timezone), (instant) =>
      instant.getTime() > from.getTime()
        ? Result.succeed(instant)
        : Result.fail(SCHEDULE_REFUSAL.PAST),
    );
  }

  return Result.map(readCron(schedule.cron, schedule.timezone), (cron) => Cron.next(cron, from));
}

export function nextScheduledRun(schedule: Schedule, after: Date): Date | undefined {
  return Result.getOrUndefined(readSchedule(schedule, after));
}

export function scheduleNextRuns(schedule: Schedule, now: Date, count: number): readonly number[] {
  const runs: number[] = [];
  let after = now;

  while (runs.length < count) {
    const next = nextScheduledRun(schedule, after);

    if (next === undefined) break;
    runs.push(next.getTime());
    after = next;
  }

  return runs;
}

export function scheduleRunsPerDay(
  schedule: { readonly cron: string; readonly timezone: string },
  from: Date,
): number | undefined {
  const read = readCron(schedule.cron, schedule.timezone);

  if (Result.isFailure(read)) return undefined;
  const cron = read.success;

  const timesInDay =
    (cron.minutes.size || RUNS_PER_DAY.MINUTES_IN_HOUR) *
    (cron.hours.size || RUNS_PER_DAY.HOURS_IN_DAY);

  const anyTimeOfDay = Cron.make({
    ...cron,
    seconds: [],
    minutes: [],
    hours: [],
    tz: Option.getOrUndefined(cron.tz),
  });

  let days = 0;

  for (let day = 1; day <= RUNS_PER_DAY.WINDOW_DAYS; day += 1) {
    if (Cron.match(anyTimeOfDay, from.getTime() + day * RUNS_PER_DAY.DAY_MS)) days += 1;
  }

  return (timesInDay * days) / RUNS_PER_DAY.WINDOW_DAYS;
}
