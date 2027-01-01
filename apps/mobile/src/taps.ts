const TOUCH_END = "touchend";

const TOUCH_ENDS: ReadonlySet<string> = new Set([TOUCH_END, "pointerup", "click"]);

const TOUCH_STARTS: ReadonlySet<string> = new Set(["touchstart", "pointerdown"]);

const EVENT_TIMING_FLOOR_MS = 16;

export const SAME_TOUCH_MS = 1;

const KEPT_TOUCHES = 16;

interface EventTimingInit extends PerformanceObserverInit {
  readonly durationThreshold?: number;
}

const EVENT_WATCH: EventTimingInit = {
  type: "event",
  buffered: true,
  durationThreshold: EVENT_TIMING_FLOOR_MS,
};

const touchEnds: number[] = [];

const touchStarts: number[] = [];

type TouchEntry = Pick<PerformanceEntry, "name" | "startTime">;

function keepTouches(kept: number[], names: ReadonlySet<string>, entries: readonly TouchEntry[]) {
  for (const entry of entries) {
    if (!names.has(entry.name)) continue;

    if (!kept.some((at) => Math.abs(at - entry.startTime) < SAME_TOUCH_MS)) {
      kept.push(entry.startTime);
    }
  }

  kept.sort((left, right) => left - right);

  if (kept.length > KEPT_TOUCHES) kept.splice(0, kept.length - KEPT_TOUCHES);
}

function keepTouchTimes(entries: readonly TouchEntry[]): void {
  keepTouches(touchEnds, TOUCH_ENDS, entries);
  keepTouches(touchStarts, TOUCH_STARTS, entries);
}

const touchWatch = new PerformanceObserver((list) => keepTouchTimes(list.getEntries()));

touchWatch.observe(EVENT_WATCH);

export function touchPaints<Entry extends Pick<PerformanceEntry, "name">>(
  entries: readonly Entry[],
): readonly Entry[] {
  return entries.filter(({ name }) => name === TOUCH_END);
}

export function keepTapEnd(at: number): void {
  keepTouchTimes([{ name: TOUCH_END, startTime: at }]);
}

export function lastTapAt(): number | undefined {
  return touchEnds.at(-1);
}

export function lastTouchBetween(from: number, to: number): number | undefined {
  keepTouchTimes(touchWatch.takeRecords());

  return touchEnds.findLast((at) => at > from && at <= to);
}

export function lastPressInBetween(from: number, to: number): number | undefined {
  keepTouchTimes(touchWatch.takeRecords());

  return touchStarts.findLast((at) => at > from && at <= to);
}
