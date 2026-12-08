// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  SURFACE_FAMILY,
  SURFACE_KIND,
  SURFACE_PLACEHOLDER,
  SURFACE_PLATFORM,
} from "@repo/features/surface-open";
import { afterEach, test, vi } from "vitest";
import type { PanelSpan } from "./panel-spans.js";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  installSurfaceOpenRecorder,
  noteSurfaceNavigation,
} from "./surface-open-span.js";

const PRESSED_AT = 1_000_000;

let uninstall: (() => void) | undefined;

afterEach(() => {
  uninstall?.();
  uninstall = undefined;
  window.document.body.replaceChildren();
  vi.restoreAllMocks();
});

function opened(kind: typeof SURFACE_KIND.TASK | typeof SURFACE_KIND.COMMENTS) {
  return beginSurfaceOpen(
    {
      family: SURFACE_FAMILY.TASKS,
      kind,
      switched: true,
      heldSome: true,
      heldNewest: true,
      placeholder: SURFACE_PLACEHOLDER.NONE,
    },
    "task-a",
  );
}

test("one press that opens a task's page and its comments together times both from the press", () => {
  const spans: PanelSpan[] = [];
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  vi.spyOn(Date, "now").mockReturnValue(PRESSED_AT);
  vi.spyOn(performance, "now").mockReturnValue(PRESSED_AT + 500);
  const row = window.document.createElement("div");
  row.className = "ui-list-row-main";
  window.document.body.append(row);
  row.click();

  const page = opened(SURFACE_KIND.TASK);
  const comments = opened(SURFACE_KIND.COMMENTS);
  assert.ok(page !== undefined && comments !== undefined);
  endSurfaceOpen(page, 1);
  endSurfaceOpen(comments, 1);

  assert.equal(spans.length, 2);
  assert.equal(spans[1]?.startedAt, spans[0]?.startedAt);
});

function input(kind: "key" | "pointer" | "dispatched", at: number): Event {
  const event =
    kind === "key"
      ? new KeyboardEvent("keydown", { key: "k", bubbles: true })
      : new MouseEvent("click", { bubbles: true, detail: kind === "pointer" ? 1 : 0 });

  vi.spyOn(event, "timeStamp", "get").mockReturnValue(at);

  return event;
}

let pressedRun = 2;

test.each([
  ["a key whose handling moves the panel times the open from the key", "key", true, true, true],
  [
    "a click whose handling moves the panel times the open from the click",
    "pointer",
    true,
    true,
    true,
  ],
  [
    "a move after the key's handling ended leaves the open timed from its start",
    "key",
    true,
    false,
    false,
  ],
  ["a key that moves nothing leaves the open timed from its start", "key", false, true, false],
  [
    "a click the panel dispatched itself leaves the open timed from its start",
    "dispatched",
    true,
    true,
    false,
  ],
] as const)("%s", (_, kind, hrefChanged, withinHandling, led) => {
  const spans: PanelSpan[] = [];
  pressedRun += 1;
  const pressedAt = PRESSED_AT * pressedRun;
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  vi.spyOn(Date, "now").mockReturnValue(pressedAt);
  vi.spyOn(performance, "now").mockReturnValue(pressedAt + 500);
  window.document.body.dispatchEvent(input(kind, pressedAt));

  if (!withinHandling) vi.runAllTimers();
  noteSurfaceNavigation({ hrefChanged });
  const page = opened(SURFACE_KIND.TASK);
  assert.ok(page !== undefined);
  endSurfaceOpen(page, 1);
  vi.useRealTimers();

  assert.equal(spans[0]?.startedAt, led ? pressedAt - 500 : pressedAt);
});

test("a move with no input of its own retires the lead an earlier move took", () => {
  const spans: PanelSpan[] = [];
  pressedRun += 1;
  const pressedAt = PRESSED_AT * pressedRun;
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  vi.spyOn(Date, "now").mockReturnValue(pressedAt);
  vi.spyOn(performance, "now").mockReturnValue(pressedAt + 500);
  window.document.body.dispatchEvent(input("pointer", pressedAt));
  noteSurfaceNavigation({ hrefChanged: true });
  noteSurfaceNavigation({ hrefChanged: true });
  const page = opened(SURFACE_KIND.TASK);
  assert.ok(page !== undefined);
  endSurfaceOpen(page, 1);

  assert.equal(spans[0]?.startedAt, pressedAt);
});
