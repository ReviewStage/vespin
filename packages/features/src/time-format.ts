import { DAY_MS, HOUR_MS, MINUTE_MS, SECOND_MS } from "@repo/runtime/vocabulary";
import { madeOnUse } from "./made-on-use.js";

const WEEK_MS = 7 * DAY_MS;
const MINUTE_SECONDS = 60;
const HOUR_MINUTES = 60;
const DAY_HOURS = 24;

const DAYS_COUNTED_PAST = 2;

const SINCE_UNITS = [
  [WEEK_MS, "w"],
  [DAY_MS, "d"],
  [HOUR_MS, "h"],
  [MINUTE_MS, "m"],
] as const;

const WEEKS_COUNTED = 5 * WEEK_MS;

const LOCALE = "en-US";

const DAY_OF_YEAR = madeOnUse(
  () => new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric" }),
);

const DAY_WITH_YEAR = madeOnUse(
  () =>
    new Intl.DateTimeFormat(LOCALE, {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
);

const WEEKDAY = madeOnUse(() => new Intl.DateTimeFormat(LOCALE, { weekday: "long" }));

const WEEKDAY_AND_DAY = madeOnUse(
  () =>
    new Intl.DateTimeFormat(LOCALE, {
      weekday: "long",
      month: "short",
      day: "numeric",
    }),
);

const WEEKDAY_AND_DAY_WITH_YEAR = madeOnUse(
  () =>
    new Intl.DateTimeFormat(LOCALE, {
      weekday: "long",
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
);

const DAY_AND_TIME = madeOnUse(
  () =>
    new Intl.DateTimeFormat(LOCALE, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }),
);

const MOMENT = madeOnUse(
  () => new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeStyle: "short" }),
);

const TIME_OF_DAY = madeOnUse(() => new Intl.DateTimeFormat(LOCALE, { timeStyle: "short" }));

const CLOCK = madeOnUse(
  () => new Intl.DateTimeFormat(LOCALE, { hour: "numeric", minute: "2-digit" }),
);

const WEEKDAY_AND_TIME = madeOnUse(
  () =>
    new Intl.DateTimeFormat(LOCALE, {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    }),
);

const UTC_DAY = madeOnUse(
  () => new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeZone: "UTC" }),
);

const UTC_DAY_TICK = madeOnUse(
  () =>
    new Intl.DateTimeFormat(LOCALE, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }),
);

const UTC_DAY_HEADING = madeOnUse(
  () => new Intl.DateTimeFormat(LOCALE, { dateStyle: "long", timeZone: "UTC" }),
);

const UTC_DAY_SPAN = madeOnUse(
  () =>
    new Intl.DateTimeFormat(LOCALE, {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }),
);

const UTC_MONTH = madeOnUse(
  () =>
    new Intl.DateTimeFormat(LOCALE, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }),
);

const UTC_INSTANT = madeOnUse(
  () =>
    new Intl.DateTimeFormat(LOCALE, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    }),
);

const SPAN_DASH = " – ";

const NOW_WORD = "now";

const DISTANCE_UNITS = [
  [DAY_MS, "d"],
  [HOUR_MS, "h"],
  [MINUTE_MS, "m"],
] as const;

const HEARD_UNITS = [
  [WEEK_MS, "week"],
  [DAY_MS, "day"],
  [HOUR_MS, "hour"],
  [MINUTE_MS, "minute"],
] as const;

const AHEAD_WORD = "in ";

const AGO_WORD = " ago";

function dateText(at: number, now: number, year: boolean): string {
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();

  return (sameYear || !year ? DAY_OF_YEAR : DAY_WITH_YEAR)().format(at);
}

function midnightOf(at: number): number {
  const date = new Date(at);

  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function sinceCount(elapsed: number): string | undefined {
  if (elapsed >= WEEKS_COUNTED) return undefined;
  const unit = SINCE_UNITS.find(([span]) => elapsed >= span);

  return unit === undefined ? undefined : `${Math.floor(elapsed / unit[0])}${unit[1]}`;
}

export function sinceText(at: number, now: number, { year = true } = {}): string {
  const elapsed = Math.max(0, now - at);

  if (elapsed >= WEEKS_COUNTED) return dateText(at, now, year);

  return sinceCount(elapsed) ?? NOW_WORD;
}

export function agoText(at: number, now: number): string {
  const count = sinceCount(Math.max(0, now - at));

  return count === undefined ? sinceText(at, now) : `${count}${AGO_WORD}`;
}

export function sinceHeard(at: number, now: number): string {
  const elapsed = Math.max(0, now - at);

  if (elapsed >= WEEKS_COUNTED) return sinceText(at, now);
  const unit = HEARD_UNITS.find(([span]) => elapsed >= span);

  if (unit === undefined) return NOW_WORD;
  const count = Math.floor(elapsed / unit[0]);

  return `${count} ${unit[1]}${count === 1 ? "" : "s"}${AGO_WORD}`;
}

export function provenanceText(at: number, now: number): string {
  return now - at < WEEK_MS ? agoText(at, now) : dateOfText(at, now);
}

export function momentText(at: number): string {
  return MOMENT().format(at);
}

export function spanText(ms: number): string | undefined {
  const unit = DISTANCE_UNITS.find(([span]) => ms >= span);

  return unit === undefined ? undefined : `${Math.floor(ms / unit[0])}${unit[1]}`;
}

export function distanceText(deltaMs: number): string {
  const count = spanText(Math.abs(deltaMs));

  if (count === undefined) return NOW_WORD;

  return deltaMs > 0 ? `${AHEAD_WORD}${count}` : `${count}${AGO_WORD}`;
}

export function dueText(at: number, now: number): string {
  if (midnightOf(at) === midnightOf(now)) return TIME_OF_DAY().format(at);

  return at > now && at - now < WEEK_MS ? WEEKDAY_AND_TIME().format(at) : dateText(at, now, true);
}

export function untilText(at: number, now: number): string {
  return at - now < DAY_MS ? distanceText(at - now) : dueText(at, now);
}

export function scheduledText(at: number, now: number): string {
  const daysAhead = Math.round((midnightOf(at) - midnightOf(now)) / DAY_MS);

  if (daysAhead === 0) return `Today ${TIME_OF_DAY().format(at)}`;

  if (daysAhead === 1) return `Tomorrow ${TIME_OF_DAY().format(at)}`;

  return daysAhead > 1 && daysAhead < 7 ? WEEKDAY_AND_TIME().format(at) : DAY_AND_TIME().format(at);
}

export function dayAndTimeText(at: number): string {
  return DAY_AND_TIME().format(at);
}

export function clockText(hour: number, minute: number): string {
  const half = hour < 12 ? "AM" : "PM";

  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${half}`;
}

export function clockTime({
  hour,
  minute,
}: {
  readonly hour: number;
  readonly minute: number;
}): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function dateOfText(at: number, now: number): string {
  return dateText(at, now, true);
}

export function dayText(at: number): string {
  return DAY_WITH_YEAR().format(at);
}

function dayWord(at: number, now: number): string {
  const daysAgo = Math.round((midnightOf(now) - midnightOf(at)) / DAY_MS);

  if (daysAgo === 0) return "Today";

  if (daysAgo === 1) return "Yesterday";

  return daysAgo > 1 && daysAgo < 7 ? WEEKDAY().format(at) : dateText(at, now, true);
}

export function dayRuleText(at: number, now: number): string {
  const daysAgo = Math.round((midnightOf(now) - midnightOf(at)) / DAY_MS);

  if (daysAgo === 0 || daysAgo === 1) return dayWord(at, now);
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();

  return (sameYear ? WEEKDAY_AND_DAY : WEEKDAY_AND_DAY_WITH_YEAR)().format(at);
}

export function sameDay(one: number, other: number): boolean {
  return midnightOf(one) === midnightOf(other);
}

export function timeOfDayText(at: number): string {
  return TIME_OF_DAY().format(at);
}

export function clockOfDayText(at: number): string {
  return CLOCK()
    .formatToParts(at)
    .filter((part) => part.type === "hour" || part.type === "minute" || part.type === "literal")
    .map((part) => part.value)
    .join("")
    .trim();
}

export function callHeading(startedAt: number, now: number): string {
  return `${dayWord(startedAt, now)}, ${TIME_OF_DAY().format(startedAt)}`;
}

export const WORKED_SEPARATOR = " · ";

export const WORKING_LINE = "Working…";

export const WORKED_WORDS = "Worked for ";

function twoUnits(large: number, largeUnit: string, small: number, smallUnit: string): string {
  return small === 0 ? `${large}${largeUnit}` : `${large}${largeUnit} ${small}${smallUnit}`;
}

export function workingTime(elapsedMs: number): string {
  const seconds = Math.floor(Math.max(0, elapsedMs) / SECOND_MS);

  if (seconds < MINUTE_SECONDS) return `${seconds}s`;
  const minutes = Math.floor(seconds / MINUTE_SECONDS);

  if (minutes < HOUR_MINUTES) return twoUnits(minutes, "m", seconds % MINUTE_SECONDS, "s");
  const hours = Math.floor(minutes / HOUR_MINUTES);

  if (hours < DAYS_COUNTED_PAST * DAY_HOURS)
    return twoUnits(hours, "h", minutes % HOUR_MINUTES, "m");

  return twoUnits(Math.floor(hours / DAY_HOURS), "d", hours % DAY_HOURS, "h");
}

export function timeLeftText(leftMs: number): string {
  const seconds = Math.ceil(Math.max(0, leftMs) / SECOND_MS);

  return `${Math.floor(seconds / MINUTE_SECONDS)}:${String(seconds % MINUTE_SECONDS).padStart(2, "0")}`;
}

export function workedForText(startedAt: number, endedAt: number, now: number): string {
  const ended = callHeading(endedAt, now);

  return `${WORKED_WORDS}${workingTime(endedAt - startedAt)}${WORKED_SEPARATOR}${ended}`;
}

export function runSpanText(startedAt: number, endedAt: number, now: number): string {
  const sameDay = midnightOf(startedAt) === midnightOf(endedAt);

  const clock = TIME_OF_DAY()
    .formatRange(startedAt, endedAt)
    .replace(/[\u2009\u202f]/gu, " ");

  const span = sameDay
    ? `${dayWord(startedAt, now)}, ${clock}`
    : `${callHeading(startedAt, now)}${SPAN_DASH}${callHeading(endedAt, now)}`;

  return `${span}${WORKED_SEPARATOR}${workingTime(endedAt - startedAt)}`;
}

export function playheadText(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / SECOND_MS);

  return `${Math.floor(seconds / MINUTE_SECONDS)}:${String(seconds % MINUTE_SECONDS).padStart(2, "0")}`;
}

export function formatDate(epochMs: number): string {
  return UTC_DAY().format(epochMs);
}

export function formatInstant(epochMs: number): string {
  return `${UTC_INSTANT().format(epochMs)} UTC`;
}

export function formatDayTick(day: string): string {
  return UTC_DAY_TICK().format(new Date(`${day}T00:00:00.000Z`));
}

export function formatTooltipDay(day: string, partialDay: string | undefined): string {
  return day === partialDay ? `${formatDayTick(day)} (so far today)` : formatDayTick(day);
}

export function formatDayHeading(day: string): string {
  return UTC_DAY_HEADING().format(new Date(`${day}T00:00:00.000Z`));
}

export function formatDayRange(from: string, to: string): string {
  return UTC_DAY_SPAN().formatRange(
    new Date(`${from}T00:00:00.000Z`),
    new Date(`${to}T00:00:00.000Z`),
  );
}

export function formatMonth(month: string): string {
  return UTC_MONTH().format(new Date(`${month}-01T00:00:00.000Z`));
}

export function timeZoneNames(): readonly string[] {
  return Intl.supportedValuesOf("timeZone");
}
