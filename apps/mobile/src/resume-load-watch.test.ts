import { PRODUCT_LOAD_WINDOW } from "@repo/features/analytics";
import { AppState, type AppStateStatus } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LIVE_STEP, noteLiveStep } from "./live-steps.js";
import { RESUME_WINDOW_MS, type ResumeLoad, watchResumeLoads } from "./resume-load-watch.js";

let trip: { readonly returns: number; readonly awayMs: number; readonly at: number } | undefined;
let loads: ResumeLoad[] = [];
let watching = 0;
let hear: (state: AppStateStatus) => void = () => undefined;
let stop: () => void = () => undefined;

const lastReturn = () =>
  trip === undefined
    ? null
    : { returns: trip.returns, awayMs: trip.awayMs, sinceMs: performance.now() - trip.at };

class FakeObserver {
  observe(): void {
    watching += 1;
  }

  disconnect(): void {
    watching -= 1;
  }

  takeRecords(): PerformanceEntry[] {
    return [];
  }
}

function returnNatively(awayMs: number): void {
  vi.advanceTimersByTime(awayMs);
  trip = { returns: (trip?.returns ?? 0) + 1, awayMs, at: performance.now() };
}

function resume(awayMs: number, heardAfterMs: number): void {
  hear("background");
  returnNatively(awayMs);
  vi.advanceTimersByTime(heardAfterMs);
  hear("active");
}

function stepAfter(ms: number, step: (typeof LIVE_STEP)[keyof typeof LIVE_STEP]): void {
  vi.advanceTimersByTime(ms);
  noteLiveStep(step);
}

beforeEach(() => {
  trip = undefined;
  loads = [];
  watching = 0;
  vi.useFakeTimers({ toFake: ["performance", "Date", "setTimeout", "clearTimeout"] });
  vi.stubGlobal("PerformanceObserver", FakeObserver);
  vi.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
    hear = listener;

    return { remove: () => undefined };
  });
  stop = watchResumeLoads(lastReturn, (load) => loads.push(load));
});

afterEach(() => {
  stop();
  expect(vi.getTimerCount()).toBe(0);
  expect(watching).toBe(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("times the reconnect and the first content after an answer from the native return, seconds after launch", () => {
  vi.advanceTimersByTime(5_000);
  resume(20_000, 300);
  stepAfter(50, LIVE_STEP.DELIVERED);
  stepAfter(300, LIVE_STEP.CONNECTED);
  stepAfter(400, LIVE_STEP.ANSWERED);
  stepAfter(200, LIVE_STEP.DELIVERED);
  stepAfter(5_000, LIVE_STEP.CONNECTED);
  stepAfter(0, LIVE_STEP.DELIVERED);
  expect(loads).toEqual([]);
  vi.advanceTimersByTime(RESUME_WINDOW_MS);

  expect(loads).toEqual([
    {
      long_tasks: 0,
      long_task_ms: 0,
      longest_task_ms: 0,
      deliveries: 0,
      away_seconds: 15,
      load_window: PRODUCT_LOAD_WINDOW.WHOLE,
      reconnect_ms: 600,
      fresh_ms: 1_000,
    },
  ]);
});

it("counts a resume cut short by the background once, with only what it reached", () => {
  resume(10_000, 100);
  stepAfter(400, LIVE_STEP.CONNECTED);
  stepAfter(100, LIVE_STEP.ANSWERED);
  hear("background");
  stepAfter(100, LIVE_STEP.DELIVERED);
  vi.advanceTimersByTime(RESUME_WINDOW_MS);

  expect(loads).toHaveLength(1);
  expect(loads[0]).toMatchObject({
    load_window: PRODUCT_LOAD_WINDOW.CUT_SHORT,
    reconnect_ms: 500,
  });
  expect(loads[0]).not.toHaveProperty("fresh_ms");
});

it("ends a resume that never reconnects at its window, with neither time", () => {
  resume(10_000, 100);
  vi.advanceTimersByTime(RESUME_WINDOW_MS);
  noteLiveStep(LIVE_STEP.CONNECTED);

  expect(loads).toHaveLength(1);
  expect(loads[0]).toMatchObject({ load_window: PRODUCT_LOAD_WINDOW.WHOLE });
  expect(loads[0]).not.toHaveProperty("reconnect_ms");
  expect(loads[0]).not.toHaveProperty("fresh_ms");
});

it("gives a second return's reconnect to the second when the leaving was never heard", () => {
  resume(10_000, 100);
  returnNatively(30_000);
  noteLiveStep(LIVE_STEP.CONNECTED);
  hear("active");
  stepAfter(200, LIVE_STEP.CONNECTED);
  hear("background");

  expect(loads).toHaveLength(2);
  expect(loads[0]).toMatchObject({ load_window: PRODUCT_LOAD_WINDOW.CUT_SHORT, away_seconds: 5 });
  expect(loads[0]).not.toHaveProperty("reconnect_ms");
  expect(loads[1]).toMatchObject({ away_seconds: 30, reconnect_ms: 200 });
});

it("counts nothing for an app that was only inactive, and leaves no timer when it stops", () => {
  hear("inactive");
  hear("active");
  vi.advanceTimersByTime(RESUME_WINDOW_MS);
  resume(1_000, 100);
  stop();
  vi.advanceTimersByTime(RESUME_WINDOW_MS);

  expect(loads).toEqual([]);
});
