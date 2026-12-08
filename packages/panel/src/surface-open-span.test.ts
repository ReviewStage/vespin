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
  vi.useRealTimers();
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

const INPUT = {
  KEY: "key",
  CLICK: "click",
  KEY_THEN_DISPATCHED_CLICK: "key-then-dispatched-click",
} as const;

type Input = (typeof INPUT)[keyof typeof INPUT];

function pressed(input: Input, at: number): void {
  if (input === INPUT.CLICK) {
    const click = new MouseEvent("click", { bubbles: true, detail: 1 });

    vi.spyOn(click, "timeStamp", "get").mockReturnValue(at);
    window.document.body.dispatchEvent(click);

    return;
  }

  const key = new KeyboardEvent("keydown", { key: "Enter", bubbles: true });
  vi.spyOn(key, "timeStamp", "get").mockReturnValue(at);
  window.document.body.dispatchEvent(key);

  if (input === INPUT.KEY) return;
  const click = new MouseEvent("click", { bubbles: true, detail: 0 });

  vi.spyOn(click, "timeStamp", "get").mockReturnValue(at + 200);
  window.document.body.dispatchEvent(click);
}

test.each([
  ["a key whose handling moves the panel times the open from the key", INPUT.KEY, true, true, true],
  [
    "a click whose handling moves the panel times the open from the click",
    INPUT.CLICK,
    true,
    true,
    true,
  ],
  [
    "a key the page answers with its own click times the open from the key",
    INPUT.KEY_THEN_DISPATCHED_CLICK,
    true,
    true,
    true,
  ],
  [
    "a move after the key's handling ended leaves the open timed from its start",
    INPUT.KEY,
    true,
    false,
    false,
  ],
  ["a key that moves nothing leaves the open timed from its start", INPUT.KEY, false, true, false],
] as const)("%s", (_, input, hrefChanged, withinHandling, led) => {
  const spans: PanelSpan[] = [];
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  vi.spyOn(Date, "now").mockReturnValue(PRESSED_AT);
  vi.spyOn(performance, "now").mockReturnValue(PRESSED_AT + 500);
  pressed(input, PRESSED_AT);

  if (!withinHandling) vi.runAllTimers();
  noteSurfaceNavigation({ hrefChanged });
  const page = opened(SURFACE_KIND.TASK);
  assert.ok(page !== undefined);
  endSurfaceOpen(page, 1);

  assert.equal(spans[0]?.startedAt, led ? PRESSED_AT - 500 : PRESSED_AT);
});

test("a move with no input of its own retires the lead an earlier move took", () => {
  const spans: PanelSpan[] = [];
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  vi.spyOn(Date, "now").mockReturnValue(PRESSED_AT);
  vi.spyOn(performance, "now").mockReturnValue(PRESSED_AT + 500);
  pressed(INPUT.KEY, PRESSED_AT);
  noteSurfaceNavigation({ hrefChanged: true });
  vi.runAllTimers();
  noteSurfaceNavigation({ hrefChanged: true });
  const page = opened(SURFACE_KIND.TASK);
  assert.ok(page !== undefined);
  endSurfaceOpen(page, 1);

  assert.equal(spans[0]?.startedAt, PRESSED_AT);
});

test("a key whose handling moves the panel and is redirected times the open from the key", () => {
  const spans: PanelSpan[] = [];
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  vi.spyOn(Date, "now").mockReturnValue(PRESSED_AT);
  vi.spyOn(performance, "now").mockReturnValue(PRESSED_AT + 500);
  pressed(INPUT.KEY, PRESSED_AT);
  noteSurfaceNavigation({ hrefChanged: true });
  noteSurfaceNavigation({ hrefChanged: true });
  const page = opened(SURFACE_KIND.TASK);
  assert.ok(page !== undefined);
  endSurfaceOpen(page, 1);

  assert.equal(spans[0]?.startedAt, PRESSED_AT - 500);
});
