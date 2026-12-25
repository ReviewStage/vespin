import { onTestFinished } from "vitest";

const NEXT_PAINT_MS = 24;

const heard: ((list: PerformanceObserverEntryList) => void)[] = [];

class EventTimingObserver {
  static readonly supportedEntryTypes = ["event"];

  constructor(callback: (list: PerformanceObserverEntryList) => void) {
    heard.push(callback);
  }

  observe(): void {}

  disconnect(): void {}
}

export function fakeEventTiming(): void {
  const real = Object.getOwnPropertyDescriptor(globalThis, "PerformanceObserver");
  Object.defineProperty(globalThis, "PerformanceObserver", {
    configurable: true,
    value: EventTimingObserver,
  });

  onTestFinished(() => {
    if (real === undefined) Reflect.deleteProperty(globalThis, "PerformanceObserver");
    else Object.defineProperty(globalThis, "PerformanceObserver", real);
    heard.length = 0;
  });
}

export function pressRow(startTime: number): void {
  const row = document.body.appendChild(document.createElement("div"));
  row.className = "ui-list-row-main";
  const press = new MouseEvent("click", { bubbles: true });
  Object.defineProperty(press, "timeStamp", { value: startTime });
  row.dispatchEvent(press);
}

export function paintTimed(
  timed: Pick<PerformanceEventTiming, "startTime" | "processingEnd"> &
    Partial<Pick<PerformanceEventTiming, "processingStart">>,
): void {
  const entry: PerformanceEventTiming = {
    name: "click",
    entryType: "event",
    startTime: timed.startTime,
    processingStart: timed.processingStart ?? timed.startTime,
    processingEnd: timed.processingEnd,
    duration: NEXT_PAINT_MS,
    cancelable: true,
    interactionId: 1,
    target: null,
    toJSON: () => ({}),
  };

  const list: PerformanceObserverEntryList = {
    getEntries: () => [entry],
    getEntriesByName: () => [entry],
    getEntriesByType: () => [entry],
  };

  for (const callback of heard) callback(list);
}
