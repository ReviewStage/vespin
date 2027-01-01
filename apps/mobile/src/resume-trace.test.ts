import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { AppState, type AppStateStatus } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RESUME_CAP_MS, RESUME_OUTCOME, type ResumeEnd, watchResumes } from "./resume-trace.js";
import { noteScreen } from "./shown-screen.js";

interface Trip {
  readonly returns: number;
  readonly awayMs: number;
  readonly at: number;
}

let trip: Trip | undefined;

const lastReturn = () =>
  trip === undefined
    ? null
    : { returns: trip.returns, awayMs: trip.awayMs, sinceMs: Date.now() - trip.at };

let ends: ResumeEnd[] = [];
let frames: (() => void)[] = [];
let hear: (state: AppStateStatus) => void = () => undefined;
let stop: () => void = () => undefined;

const drawFrame = () => {
  for (const frame of frames.splice(0)) frame();
};

function returnNatively(awayMs: number): number {
  vi.advanceTimersByTime(awayMs);
  const at = Date.now();
  trip = { returns: (trip?.returns ?? 0) + 1, awayMs, at };

  return at;
}

function resume({ awayMs, heardAfterMs }: { awayMs: number; heardAfterMs: number }): number {
  hear("background");
  const at = returnNatively(awayMs);
  vi.advanceTimersByTime(heardAfterMs);
  hear("active");

  return at;
}

beforeEach(() => {
  ends = [];
  frames = [];
  trip = undefined;
  vi.useFakeTimers({ toFake: ["performance", "Date", "setTimeout", "clearTimeout"] });
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
  vi.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
    hear = listener;

    return { remove: () => undefined };
  });
  stop = watchResumes(lastReturn, (ended) => ends.push(ended));
});

afterEach(() => {
  stop();
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("times a resume from the native return to the first frame after it, once", () => {
  noteScreen("/tasks/[id]", performance.now());
  const startedAt = resume({ awayMs: 20_000, heardAfterMs: 300 });
  vi.advanceTimersByTime(40);
  drawFrame();
  vi.advanceTimersByTime(RESUME_CAP_MS);
  hear("background");

  expect(ends).toEqual([
    {
      startedAt,
      activeAt: startedAt + 300,
      endedAt: startedAt + 340,
      outcome: RESUME_OUTCOME.SETTLED,
      awaySeconds: 15,
      place: { screen: "/tasks/[id]", surface: PRODUCT_SURFACE.TASK },
    },
  ]);
});

it("counts no resume for an app that was only inactive", () => {
  hear("inactive");
  hear("active");
  drawFrame();

  expect(ends).toEqual([]);
});

it("ends a resume as backgrounded when the app leaves before a frame", () => {
  const startedAt = resume({ awayMs: 1_000, heardAfterMs: 100 });
  vi.advanceTimersByTime(50);
  hear("background");
  drawFrame();

  expect(ends).toMatchObject([
    { startedAt, endedAt: startedAt + 150, outcome: RESUME_OUTCOME.BACKGROUNDED },
  ]);
});

it("ends a resume that never draws at the cap", () => {
  const startedAt = resume({ awayMs: 1_000, heardAfterMs: 100 });
  vi.advanceTimersByTime(RESUME_CAP_MS);
  drawFrame();

  expect(ends).toMatchObject([
    { startedAt, endedAt: startedAt + RESUME_CAP_MS, outcome: RESUME_OUTCOME.TIMED_OUT },
  ]);
});

it("times a resume whose leaving was never heard, and holds one heard after the cap to the cap", () => {
  const startedAt = returnNatively(1_000);
  vi.advanceTimersByTime(RESUME_CAP_MS + 2_000);
  hear("active");
  vi.advanceTimersByTime(0);
  const cappedAt = startedAt + RESUME_CAP_MS;

  expect(ends).toMatchObject([
    { startedAt, activeAt: cappedAt, endedAt: cappedAt, outcome: RESUME_OUTCOME.TIMED_OUT },
  ]);
});

it("ends the first resume when the app left, not when a suspended app hears of it at the second", () => {
  const first = resume({ awayMs: 1_000, heardAfterMs: 100 });
  vi.advanceTimersByTime(50);
  vi.setSystemTime(Date.now() + 60_000);
  const second = Date.now();
  trip = { returns: 2, awayMs: 60_000, at: second };
  hear("background");
  hear("active");
  vi.advanceTimersByTime(16);
  drawFrame();

  expect(ends).toMatchObject([
    { startedAt: first, endedAt: first + 150, outcome: RESUME_OUTCOME.BACKGROUNDED },
    { startedAt: second, endedAt: second + 16, outcome: RESUME_OUTCOME.SETTLED, awaySeconds: 60 },
  ]);
});
