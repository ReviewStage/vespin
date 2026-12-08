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

test.each([
  ["a key that moves the panel times the open from the key", 3, true, 50, true],
  ["a key the panel moves long after leaves the open timed from its start", 4, true, 400, false],
  ["a key that moves nothing leaves the open timed from its start", 5, false, 50, false],
])("%s", (_, run, hrefChanged, movedAfter, led) => {
  const spans: PanelSpan[] = [];
  const pressedAt = PRESSED_AT * run;
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  const key = new KeyboardEvent("keydown", { key: "k", bubbles: true });
  vi.spyOn(key, "timeStamp", "get").mockReturnValue(pressedAt);
  vi.spyOn(Date, "now").mockReturnValue(pressedAt);
  const now = vi.spyOn(performance, "now").mockReturnValue(pressedAt + movedAfter);
  window.document.body.dispatchEvent(key);
  noteSurfaceNavigation({ hrefChanged });
  now.mockReturnValue(pressedAt + 500);
  const page = opened(SURFACE_KIND.TASK);
  assert.ok(page !== undefined);
  endSurfaceOpen(page, 1);

  assert.equal(spans[0]?.startedAt, led ? pressedAt - 500 : pressedAt);
});
