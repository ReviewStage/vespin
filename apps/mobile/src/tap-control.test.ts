import { PRODUCT_CONTROL } from "@repo/features/analytics";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { notePick } from "./row-picks.js";
import { tapControl } from "./tap-control.js";
import { keepTapEnd } from "./taps.js";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"], now: 1_000_000 });
});

afterEach(() => {
  vi.useRealTimers();
});

it("names the control by the pick a tap led, and leaves a tap before it unnamed", () => {
  vi.advanceTimersByTime(1_000);
  const first = performance.now();
  keepTapEnd(first);
  vi.advanceTimersByTime(300);
  const second = performance.now();
  keepTapEnd(second);
  vi.advanceTimersByTime(40);
  notePick();
  vi.advanceTimersByTime(1_000);

  expect(tapControl(first)).toEqual({});
  expect(tapControl(second)).toEqual({ control: PRODUCT_CONTROL.ROW });
});
