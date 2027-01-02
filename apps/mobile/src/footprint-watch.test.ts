import { foregroundClockOver } from "@repo/runtime/effect";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchFootprint } from "./footprint-watch.js";

const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

function watched(readings: { megabytes: number | null }, front = true) {
  const clock = foregroundClockOver(() => performance.now(), front);
  const kept: number[] = [];
  const counted: number[] = [];

  const stop = watchFootprint({
    clock,
    read: () => readings.megabytes,
    keep: (megabytes) => kept.push(megabytes),
    count: (megabytes) => counted.push(megabytes),
  });

  return { clock, kept, counted, stop };
}

it("keeps the footprint at once and every minute in front, and counts it at once and every five", () => {
  const readings = { megabytes: 200 };
  const { clock, kept, counted, stop } = watched(readings);

  vi.advanceTimersByTime(0);
  expect([kept, counted]).toEqual([[200], [200]]);

  readings.megabytes = 300;
  vi.advanceTimersByTime(MINUTE);
  expect([kept, counted]).toEqual([[200, 300], [200]]);

  clock.away();
  vi.advanceTimersByTime(30 * MINUTE);
  expect([kept, counted]).toEqual([[200, 300], [200]]);

  clock.back();
  vi.advanceTimersByTime(4 * MINUTE);
  expect(kept).toHaveLength(6);
  expect(counted).toEqual([200, 300]);

  stop();
  vi.advanceTimersByTime(10 * MINUTE);
  expect(kept).toHaveLength(6);
  expect(counted).toHaveLength(2);
});

it("waits for the front to take its first reading when the app launched in the background", () => {
  const { clock, kept, counted, stop } = watched({ megabytes: 200 }, false);

  vi.advanceTimersByTime(10 * MINUTE);
  expect([kept, counted]).toEqual([[], []]);

  clock.back();
  vi.advanceTimersByTime(0);
  expect([kept, counted]).toEqual([[200], [200]]);
  stop();
});

it("keeps and counts nothing when iOS refuses the reading", () => {
  const { kept, counted, stop } = watched({ megabytes: null });

  vi.advanceTimersByTime(5 * MINUTE);
  expect([kept, counted]).toEqual([[], []]);
  stop();
});
