// @vitest-environment jsdom

import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import {
  installPanelSpanRecorder,
  notePlaceAsked,
  notePlaceDrawn,
  PANEL_SPAN,
  PANEL_SPAN_ATTRIBUTE,
  type PanelSpan,
} from "./panel-spans.js";

const NEXT_PAINT_MS = 24;
const PRESSED_AGO_MS = 200;

const heard: ((list: PerformanceObserverEntryList) => void)[] = [];

class EventTimingObserver {
  static readonly supportedEntryTypes = ["event"];

  constructor(callback: (list: PerformanceObserverEntryList) => void) {
    heard.push(callback);
  }

  observe(): void {}

  disconnect(): void {}
}

const realObserver = Object.getOwnPropertyDescriptor(globalThis, "PerformanceObserver");

afterEach(() => {
  if (realObserver === undefined) Reflect.deleteProperty(globalThis, "PerformanceObserver");
  else Object.defineProperty(globalThis, "PerformanceObserver", realObserver);
  heard.length = 0;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function pressRow(startTime: number): void {
  const row = document.body.appendChild(document.createElement("div"));
  row.className = "ui-list-row-main";
  const press = new MouseEvent("click", { bubbles: true });
  Object.defineProperty(press, "timeStamp", { value: startTime });
  row.dispatchEvent(press);
}

function paintTimed(timed: Pick<PerformanceEventTiming, "startTime" | "processingEnd">): void {
  const entry: PerformanceEventTiming = {
    name: "click",
    entryType: "event",
    startTime: timed.startTime,
    processingStart: timed.startTime,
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

function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();

    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };

    channel.port2.postMessage(undefined);
  });
}

function observeFrames(): void {
  Object.defineProperty(globalThis, "PerformanceObserver", {
    configurable: true,
    value: EventTimingObserver,
  });
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
}

async function settled(spans: readonly PanelSpan[]): Promise<void> {
  for (let turn = 0; turn < 3 && spans.length === 0; turn += 1) await nextTask();
}

test("A press whose page draws after the press's next paint ends at the page's paint", async () => {
  observeFrames();
  const spans: PanelSpan[] = [];
  const uninstall = installPanelSpanRecorder((span) => spans.push(span));
  const startTime = performance.now() - PRESSED_AGO_MS;

  pressRow(startTime);
  notePlaceAsked();
  paintTimed({ startTime, processingEnd: performance.now() });
  assert.equal(spans.length, 0);

  notePlaceDrawn();
  await settled(spans);
  uninstall();

  const [span] = spans;
  assert.equal(span?.name, PANEL_SPAN.ROW_PRESS);
  assert.ok(span.endedAt - span.startedAt >= PRESSED_AGO_MS);
  assert.ok((span.attributes()[PANEL_SPAN_ATTRIBUTE.PRESS_PAGE_WAIT] ?? 0) > 0);
});

test("A navigation that never drew leaves a later press timed to its own page", async () => {
  observeFrames();
  let now = 1_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const spans: PanelSpan[] = [];
  const uninstall = installPanelSpanRecorder((span) => spans.push(span));

  notePlaceAsked();
  now += PRESSED_AGO_MS;
  const startTime = now;
  pressRow(startTime);
  notePlaceAsked();
  paintTimed({ startTime, processingEnd: startTime + 1 });
  now += PRESSED_AGO_MS;
  notePlaceDrawn();
  await settled(spans);
  uninstall();

  const [span] = spans;
  assert.ok(span !== undefined);
  assert.equal(span.endedAt - span.startedAt, PRESSED_AGO_MS);
});

test("A press still ends at its page's paint when later navigations pass the records kept", async () => {
  observeFrames();
  const spans: PanelSpan[] = [];
  const uninstall = installPanelSpanRecorder((span) => spans.push(span));
  const startTime = performance.now() - PRESSED_AGO_MS;

  pressRow(startTime);
  notePlaceAsked();
  paintTimed({ startTime, processingEnd: performance.now() });

  for (let asked = 0; asked < 10; asked += 1) notePlaceAsked();
  notePlaceDrawn();
  await settled(spans);
  uninstall();

  const [span] = spans;
  assert.ok(span !== undefined);
  assert.ok((span.attributes()[PANEL_SPAN_ATTRIBUTE.PRESS_PAGE_WAIT] ?? 0) > 0);
});
