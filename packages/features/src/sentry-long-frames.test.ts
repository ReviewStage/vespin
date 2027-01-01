import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { observeLongFrames } from "./sentry-long-frames.js";

const SCRIPT = {
  duration: 90,
  forcedStyleAndLayoutDuration: 12,
  invoker: "https://app.example.test/assets/app.js?member=never-sent",
  invokerType: "module-script",
  sourceURL: "https://app.example.test/assets/app.js?member=never-sent#never-sent",
  sourceFunctionName: "render",
  sourceCharPosition: 7,
};

const FRAME = {
  entryType: "long-animation-frame",
  startTime: 100,
  duration: 120.4,
  blockingDuration: 70.2,
  renderStart: 190,
  styleAndLayoutStart: 200,
  scripts: [SCRIPT],
};

interface Interaction {
  readonly interactionId: number;
  readonly startTime: number;
  readonly duration: number;
}

type Entry =
  | typeof FRAME
  | (Omit<typeof FRAME, "scripts"> & { readonly scripts: [] })
  | Interaction;

const observers = new Map<string, FakeObserver>();

class FakeObserver {
  pending: Entry[] = [];

  constructor(readonly callback: (list: { readonly getEntries: () => Entry[] }) => void) {}

  observe({ type }: { readonly type: string }): void {
    observers.set(type, this);
  }

  takeRecords(): Entry[] {
    return this.pending.splice(0);
  }

  report(...entries: Entry[]): void {
    this.callback({ getEntries: () => entries });
  }
}

function observer(type: string): FakeObserver {
  const observing = observers.get(type);

  if (observing === undefined) throw new Error(`nothing observes ${type}`);

  return observing;
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000, toFake: ["Date", "performance", "setTimeout"] });
  vi.stubGlobal("PerformanceObserver", FakeObserver);
});

afterEach(() => {
  vi.useRealTimers();
  observers.clear();
});

function observed() {
  const distribution = vi.fn();
  const longFrames = observeLongFrames({ platform: "web", distribution });

  return { distribution, longFrames, origin: Date.now() - performance.now() };
}

test("each long frame is measured once, whether the observer reports it or a span takes it first", () => {
  const { distribution, longFrames, origin } = observed();
  const frames = observer("long-animation-frame");

  const options = (invokerType: string) => ({
    unit: "millisecond",
    attributes: { "script.invoker_type": invokerType, platform: "web" },
  });

  frames.report(FRAME);
  expect(distribution.mock.calls).toEqual([
    ["ui.long_animation_frame.duration_ms", 120, options("module-script")],
    ["ui.long_animation_frame.blocking_ms", 70, options("module-script")],
  ]);

  distribution.mockClear();
  frames.pending.push(
    { ...FRAME, startTime: 300, scripts: [] },
    { ...FRAME, startTime: 500, scripts: [{ ...SCRIPT, invokerType: "a new type" }] },
  );
  longFrames.of(origin, origin + 1_000);
  longFrames.of(origin, origin + 1_000);
  expect(distribution.mock.calls.map(([name, , sent]) => [name, sent])).toEqual([
    ["ui.long_animation_frame.duration_ms", options("none")],
    ["ui.long_animation_frame.blocking_ms", options("none")],
    ["ui.long_animation_frame.duration_ms", options("other")],
    ["ui.long_animation_frame.blocking_ms", options("other")],
  ]);
});

test("a span names the long frames it overlapped, its script's address without a query", () => {
  const { longFrames, origin } = observed();
  observer("long-animation-frame").report(FRAME);

  const attributes = longFrames.of(origin + 50, origin + 150);

  expect(attributes).toMatchObject({
    "long_frames.count": 1,
    "long_frames.blocking_ms": 70,
    "long_frames.longest_ms": 120,
    "long_frames.script.invoker_type": "module-script",
    "long_frames.script.invoker": "https://app.example.test/assets/app.js",
    "long_frames.script.url": "https://app.example.test/assets/app.js",
  });
  expect(JSON.stringify(attributes)).not.toContain("never-sent");
  expect(longFrames.of(origin + 400, origin + 500)).toEqual({});
});

test("an interaction names the frames up to its paint, past where its own span ends", () => {
  const { longFrames, origin } = observed();
  observer("event").report({ interactionId: 1, startTime: 40, duration: 200 });
  observer("long-animation-frame").pending.push(FRAME);
  vi.advanceTimersByTime(50);

  expect(longFrames.ofInteraction(origin + 40, origin + 60)).toMatchObject({
    "long_frames.count": 1,
  });
});
