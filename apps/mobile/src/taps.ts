export const TOUCH_ENDS: ReadonlySet<string> = new Set(["touchend", "pointerup", "click"]);

const EVENT_TIMING_FLOOR_MS = 16;

const SAME_TOUCH_MS = 1;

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

function keepTouchEnds(entries: readonly Pick<PerformanceEntry, "name" | "startTime">[]): void {
  for (const entry of entries) {
    if (!TOUCH_ENDS.has(entry.name)) continue;

    if (!touchEnds.some((at) => Math.abs(at - entry.startTime) < SAME_TOUCH_MS)) {
      touchEnds.push(entry.startTime);
    }
  }

  touchEnds.sort((left, right) => left - right);

  if (touchEnds.length > KEPT_TOUCHES) touchEnds.splice(0, touchEnds.length - KEPT_TOUCHES);
}

const touchWatch = new PerformanceObserver((list) => keepTouchEnds(list.getEntries()));

touchWatch.observe(EVENT_WATCH);

export function keepTapEnd(at: number): void {
  keepTouchEnds([{ name: "touchend", startTime: at }]);
}

export function lastTapAt(): number | undefined {
  return touchEnds.at(-1);
}

export function lastTouchBetween(from: number, to: number): number | undefined {
  keepTouchEnds(touchWatch.takeRecords());

  return touchEnds.findLast((at) => at > from && at <= to);
}
