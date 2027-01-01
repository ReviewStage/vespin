import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { profileWhileInUse } from "./sentry-profiling.js";

const PROFILER_ID = "0123456789abcdef0123456789abcdef";

let page: EventTarget;

beforeEach(() => {
  vi.useFakeTimers();
  page = new EventTarget();
  vi.stubGlobal("window", page);
});

afterEach(() => {
  vi.useRealTimers();
});

function profiled(profilerId?: string) {
  const calls: string[] = [];

  const nameProfiler = profileWhileInUse({
    uiProfiler: {
      startProfiler: () => calls.push("start"),
      stopProfiler: () => calls.push("stop"),
    },
    getGlobalScope: () => ({
      getScopeData: () => ({ contexts: { profile: { profiler_id: profilerId } } }),
    }),
  });

  return { calls, nameProfiler };
}

test.each(["pointerdown", "keydown", "wheel"])(
  "profiling stops after ten idle seconds and starts again on %s",
  (type) => {
    const { calls } = profiled();
    expect(calls).toEqual(["start"]);

    vi.advanceTimersByTime(9_999);
    expect(calls).toEqual(["start"]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["start", "stop"]);

    vi.advanceTimersByTime(60_000);
    expect(calls).toEqual(["start", "stop"]);
    page.dispatchEvent(new Event(type));
    expect(calls).toEqual(["start", "stop", "start"]);
  },
);

test("a window in steady use starts a new profile every 25 seconds", () => {
  const { calls } = profiled();

  for (let second = 1; second < 25; second++) {
    vi.advanceTimersByTime(1_000);
    page.dispatchEvent(new Event("keydown"));
  }

  expect(calls).toEqual(["start"]);
  vi.advanceTimersByTime(1_000);
  expect(calls).toEqual(["start", "stop", "start"]);
});

test("a span names the profiler only where one runs", () => {
  const setAttributes = vi.fn();

  profiled().nameProfiler({ setAttributes });
  expect(setAttributes).not.toHaveBeenCalled();

  profiled(PROFILER_ID).nameProfiler({ setAttributes });
  expect(setAttributes).toHaveBeenCalledExactlyOnceWith({
    "sentry.profiler_id": PROFILER_ID,
    "thread.id": "0",
    "thread.name": "main",
  });
});
