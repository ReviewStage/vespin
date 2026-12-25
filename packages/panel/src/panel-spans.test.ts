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
import { fakeEventTiming, paintTimed, pressRow } from "./testing/row-press-timing.js";

const PRESSED_AGO_MS = 200;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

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
  fakeEventTiming();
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
