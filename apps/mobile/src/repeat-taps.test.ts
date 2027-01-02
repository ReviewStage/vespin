import { PRODUCT_EVENT, productEventFromWire, productLoadCount } from "@repo/features/analytics";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  noteTapAnswered,
  REPEAT_RADIUS_PT,
  REPEAT_WITHIN_MS,
  type RepeatedTaps,
  repeatTaps,
} from "./repeat-taps.js";

const SPOT = { x: 120, y: 340 };

let clock = 0;
let counted: RepeatedTaps[] = [];
let tap: ReturnType<typeof repeatTaps>;

function tapEvery(ms: number, points: readonly { readonly x: number; readonly y: number }[]) {
  for (const [nth, point] of points.entries()) {
    if (nth > 0) vi.advanceTimersByTime(ms);
    tap(performance.now(), point);
  }
}

beforeEach(() => {
  counted = [];
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  clock += 100_000;
  vi.advanceTimersByTime(clock);
  tap = repeatTaps((repeat) => counted.push(repeat));
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
});

it("counts a run of taps on one spot once, after it stops, with all its taps", () => {
  const at = performance.now();
  tapEvery(200, [SPOT, SPOT, SPOT, SPOT]);
  expect(counted).toEqual([]);

  vi.advanceTimersByTime(REPEAT_WITHIN_MS);
  expect(counted).toEqual([{ at, taps: 4 }]);

  vi.advanceTimersByTime(60_000);
  expect(counted).toHaveLength(1);
});

it("counts neither one tap nor a double tap", () => {
  tapEvery(100, [SPOT]);
  vi.runAllTimers();
  tapEvery(100, [SPOT, SPOT]);
  vi.runAllTimers();

  expect(counted).toEqual([]);
});

it.each([
  [0, 1],
  [1, 0],
])("joins taps up to the radius from the first, and none past it (%i pt over)", (over, times) => {
  const edge = { x: SPOT.x + REPEAT_RADIUS_PT + over, y: SPOT.y };
  tapEvery(200, [SPOT, edge, edge]);
  vi.runAllTimers();

  expect(counted).toHaveLength(times);
});

it("counts nothing for quick taps that walk across the screen", () => {
  tapEvery(
    100,
    [0, 1, 2, 3, 4].map((step) => ({ x: SPOT.x, y: SPOT.y + step * 20 })),
  );
  vi.runAllTimers();

  expect(counted).toEqual([]);
});

it.each([
  [REPEAT_WITHIN_MS - 1, 1],
  [REPEAT_WITHIN_MS + 1, 0],
])("taps %i ms apart are counted %i times", (gap, times) => {
  tapEvery(gap, [SPOT, SPOT, SPOT]);
  vi.runAllTimers();

  expect(counted).toHaveLength(times);
});

it("counts nothing once the app answered, even after the last tap", () => {
  tapEvery(200, [SPOT, SPOT, SPOT]);
  vi.advanceTimersByTime(300);
  noteTapAnswered();
  vi.runAllTimers();

  expect(counted).toEqual([]);
});

it("starts a new run after an answer, and counts one that goes unanswered", () => {
  tapEvery(200, [SPOT, SPOT]);
  noteTapAnswered();
  vi.advanceTimersByTime(200);
  const at = performance.now();
  tapEvery(200, [SPOT, SPOT, SPOT]);
  vi.runAllTimers();

  expect(counted).toEqual([{ at, taps: 3 }]);
});

it("counts two dead spots apart", () => {
  const other = { x: SPOT.x, y: SPOT.y + 200 };
  tapEvery(200, [SPOT, SPOT, SPOT, other, other, other]);
  vi.runAllTimers();

  expect(counted.map(({ taps }) => taps)).toEqual([3, 3]);
});

it("hands on when and how many, never where on the glass", () => {
  tapEvery(200, [SPOT, SPOT, SPOT]);
  vi.runAllTimers();
  const [repeat] = counted;

  expect(Object.keys(repeat ?? {})).toEqual(["at", "taps"]);

  const event = {
    name: PRODUCT_EVENT.TAP_REPEAT,
    at: 1,
    properties: { taps: productLoadCount(repeat?.taps ?? 0) },
  };

  expect(productEventFromWire({ ...event, properties: { ...event.properties, ...SPOT } })).toEqual(
    event,
  );
});
