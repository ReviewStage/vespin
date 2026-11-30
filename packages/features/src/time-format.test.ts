import assert from "node:assert/strict";
import { test } from "vitest";
import {
  agoText,
  callHeading,
  clockText,
  distanceText,
  dueText,
  formatDayHeading,
  formatDayTick,
  formatInstant,
  playheadText,
  provenanceText,
  repliedText,
  runSpanText,
  scheduledText,
  sinceHeard,
  sinceText,
  timeLeftText,
  untilText,
  workingTime,
} from "./time-format.js";

test("a call's header names its day as today, yesterday, a weekday this week, or a date", () => {
  const now = new Date(2026, 9, 8, 18, 0).getTime();

  const at = (month: number, day: number, year = 2026) =>
    new Date(year, month, day, 15, 42).getTime();

  assert.equal(callHeading(at(9, 8), now), "Today, 3:42 PM");
  assert.equal(callHeading(at(9, 7), now), "Yesterday, 3:42 PM");
  assert.equal(callHeading(at(9, 5), now), "Monday, 3:42 PM");
  assert.equal(callHeading(at(8, 21), now), "Sep 21, 3:42 PM");
  assert.equal(callHeading(at(11, 30, 2025), now), "Dec 30, 2025, 3:42 PM");
});

test("a thread's last reply names its day in lower case and its time inside a week, and its date past it", () => {
  const now = new Date(2026, 9, 8, 18, 0).getTime();

  const at = (month: number, day: number, year = 2026) =>
    new Date(year, month, day, 15, 42).getTime();

  assert.equal(repliedText(at(9, 8), now), "today at 3:42 PM");
  assert.equal(repliedText(at(9, 7), now), "yesterday at 3:42 PM");
  assert.equal(repliedText(at(9, 5), now), "Monday at 3:42 PM");
  assert.equal(repliedText(at(8, 21), now), "Sep 21");
  assert.equal(repliedText(at(11, 30, 2025), now), "Dec 30, 2025");
});

test("a run's span names its day once where it ended on it, and both days where it crossed midnight", () => {
  const now = new Date(2026, 9, 8, 18, 0).getTime();

  const at = (day: number, hour: number, minute: number) =>
    new Date(2026, 9, day, hour, minute).getTime();

  assert.equal(runSpanText(at(8, 21, 34), at(8, 21, 43), now), "Today, 9:34 – 9:43 PM · 9m");
  assert.equal(
    runSpanText(at(7, 23, 50), at(8, 0, 10), now),
    "Yesterday, 11:50 PM – Today, 12:10 AM · 20m",
  );
});

test("a run's length counts in seconds, then minutes, then hours, then days past two of them, leaving out a zero unit", () => {
  assert.equal(workingTime(42_000), "42s");
  assert.equal(workingTime(72_000), "1m 12s");
  assert.equal(workingTime(120_000), "2m");
  assert.equal(workingTime(3_780_000), "1h 3m");
  assert.equal(workingTime(3_600_000), "1h");
  assert.equal(workingTime(47 * 3_600_000), "47h");
  assert.equal(workingTime((21 * 24 + 9) * 3_600_000 + 1_000), "21d 9h");
  assert.equal(workingTime(-5), "0s");
});

test("the time left counts down as a clock, a part second still counting, and stops at 0:00", () => {
  assert.equal(timeLeftText(252_000), "4:12");
  assert.equal(timeLeftText(251_200), "4:12");
  assert.equal(timeLeftText(5_000), "0:05");
  assert.equal(timeLeftText(-1), "0:00");
});

test("a calendar day is named in UTC whatever the zone the reader is in", () => {
  assert.equal(formatDayTick("2026-08-21"), "Aug 21");
  assert.equal(formatDayHeading("2026-08-21"), "August 21, 2026");
  assert.equal(formatInstant(Date.UTC(2026, 9, 21, 12, 4)), "Oct 21, 12:04 PM UTC");
});

test("a row, a line, and what a screen reader hears say an age with the same count", () => {
  const now = new Date(2026, 9, 23, 12, 0).getTime();
  const hoursAgo = (hours: number) => now - hours * 3_600_000;

  assert.equal(sinceText(hoursAgo(3), now), "3h");
  assert.equal(agoText(hoursAgo(3), now), "3h ago");
  assert.equal(sinceText(now - 20_000, now), "now");
  assert.equal(agoText(now - 20_000, now), "now");
  assert.equal(sinceHeard(hoursAgo(3), now), "3 hours ago");
  assert.equal(sinceHeard(hoursAgo(1), now), "1 hour ago");
  assert.equal(sinceHeard(now - 20_000, now), "now");
});

test("a provenance row says an age inside a week and the day past it", () => {
  const now = new Date(2026, 9, 23, 12, 0).getTime();
  const daysAgo = (days: number) => now - days * 86_400_000;

  assert.equal(provenanceText(daysAgo(3), now), "3d ago");
  assert.equal(provenanceText(daysAgo(11), now), "Oct 12");
});

test("a distance from now counts ahead with in and behind with ago, in days past a day", () => {
  assert.equal(distanceText(30 * 60_000), "in 30m");
  assert.equal(distanceText(-3 * 3_600_000), "3h ago");
  assert.equal(distanceText(10 * 86_400_000), "in 10d");
  assert.equal(distanceText(-3 * 86_400_000), "3d ago");
  assert.equal(distanceText(-59_000), "now");
});

test("every clock is a 12-hour one, a schedule's included", () => {
  assert.equal(clockText(14, 5), "2:05 PM");
  assert.equal(clockText(0, 0), "12:00 AM");
  assert.equal(clockText(12, 30), "12:30 PM");
  assert.equal(clockText(9, 5), "9:05 AM");
});

test("a moment to come is due at its time today, its weekday and time inside a week, and its date past that or once its day is gone", () => {
  const now = new Date(2026, 10, 6, 14, 3).getTime();
  assert.equal(dueText(new Date(2026, 10, 6, 15, 4).getTime(), now), "3:04 PM");
  assert.equal(dueText(new Date(2026, 10, 9, 9, 0).getTime(), now), "Mon 9:00 AM");
  assert.equal(dueText(new Date(2026, 10, 20, 9, 0).getTime(), now), "Nov 20");
  assert.equal(dueText(new Date(2026, 10, 3, 9, 0).getTime(), now), "Nov 3");
});

test("a scheduled run always says its time: today, tomorrow, its weekday inside a week, and its date past that", () => {
  const now = new Date(2026, 10, 6, 14, 3).getTime();
  assert.equal(scheduledText(new Date(2026, 10, 6, 15, 0).getTime(), now), "Today 3:00 PM");
  assert.equal(scheduledText(new Date(2026, 10, 7, 9, 0).getTime(), now), "Tomorrow 9:00 AM");
  assert.equal(scheduledText(new Date(2026, 10, 10, 9, 0).getTime(), now), "Tue 9:00 AM");
  assert.equal(scheduledText(new Date(2026, 10, 20, 9, 0).getTime(), now), "Nov 20, 9:00 AM");
});

test("a moment to come counts down inside a day and is due by its weekday and time past one", () => {
  const now = new Date(2026, 10, 6, 14, 3).getTime();
  assert.equal(untilText(new Date(2026, 10, 6, 16, 33).getTime(), now), "in 2h");
  assert.equal(untilText(new Date(2026, 10, 7, 11, 0).getTime(), now), "in 20h");
  assert.equal(untilText(new Date(2026, 10, 9, 9, 0).getTime(), now), "Mon 9:00 AM");
});

test("a playhead reads minutes and two-digit seconds, past an hour in minutes", () => {
  assert.equal(playheadText(72_000), "1:12");
  assert.equal(playheadText(5_400), "0:05");
  assert.equal(playheadText(3_725_000), "62:05");
  assert.equal(playheadText(-1), "0:00");
});
