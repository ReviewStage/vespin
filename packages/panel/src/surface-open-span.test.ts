// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  SURFACE_FAMILY,
  SURFACE_KIND,
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLACEHOLDER,
  SURFACE_PLATFORM,
  type SurfacePlaceholder,
} from "@repo/features/surface-open";
import { KeptPane, PlaceholderScope, Skeleton, Spinner } from "@repo/ui";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import type { PanelSpan } from "./panel-spans.js";
import {
  beginSurfaceOpen,
  endSurfaceOpen,
  installSurfaceOpenRecorder,
  noteSurfaceNavigation,
} from "./surface-open-span.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const PRESSED_AT = 1_000_000;

const DRAWN = {
  SKELETON: SURFACE_PLACEHOLDER.SKELETON,
  SPINNER: SURFACE_PLACEHOLDER.SPINNER,
} as const;

type Drawn = (typeof DRAWN)[keyof typeof DRAWN];

const WHEN = {
  BEFORE_THE_OPEN: "before",
  DURING_THE_OPEN: "during",
} as const;

type When = (typeof WHEN)[keyof typeof WHEN];

let uninstall: (() => void) | undefined;

let root: Root | undefined;

let clock = PRESSED_AT;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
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
    },
    "task-a",
  );
}

function placeholderOf(drawn: Drawn): ReactNode {
  return drawn === DRAWN.SKELETON
    ? createElement(Skeleton)
    : createElement(Spinner, { label: "Reading", delay: false });
}

function drawScoped(
  surface: typeof SURFACE_KIND.TASK | typeof SURFACE_KIND.SIDEBAR,
  drawn: Drawn,
  hidden: boolean,
) {
  const host = window.document.createElement("div");
  window.document.body.append(host);
  root = createRoot(host);

  const scoped = createElement(PlaceholderScope, {
    surfaces: [surface],
    children: placeholderOf(drawn),
  });

  act(() => root?.render(createElement(KeptPane, { shown: !hidden, children: scoped })));
}

test.each([
  {
    name: "a skeleton the task's own scope draws after the press reads as a skeleton",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWN.SKELETON,
    when: WHEN.DURING_THE_OPEN,
    hidden: false,
    placeholder: SURFACE_PLACEHOLDER.SKELETON,
  },
  {
    name: "a spinner the task's own scope draws after the press reads as a spinner",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWN.SPINNER,
    when: WHEN.DURING_THE_OPEN,
    hidden: false,
    placeholder: SURFACE_PLACEHOLDER.SPINNER,
  },
  {
    name: "a skeleton another surface draws during the open reads as none",
    surface: SURFACE_KIND.SIDEBAR,
    drawn: DRAWN.SKELETON,
    when: WHEN.DURING_THE_OPEN,
    hidden: false,
    placeholder: SURFACE_PLACEHOLDER.NONE,
  },
  {
    name: "a skeleton the task's scope draws in a hidden kept pane reads as none",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWN.SKELETON,
    when: WHEN.DURING_THE_OPEN,
    hidden: true,
    placeholder: SURFACE_PLACEHOLDER.NONE,
  },
  {
    name: "a skeleton the task's scope drew before the press reads as none",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWN.SKELETON,
    when: WHEN.BEFORE_THE_OPEN,
    hidden: false,
    placeholder: SURFACE_PLACEHOLDER.NONE,
  },
] as const satisfies readonly {
  name: string;
  surface: typeof SURFACE_KIND.TASK | typeof SURFACE_KIND.SIDEBAR;
  drawn: Drawn;
  when: When;
  hidden: boolean;
  placeholder: SurfacePlaceholder;
}[])("$name", ({ surface, drawn, when, hidden, placeholder }) => {
  const spans: PanelSpan[] = [];
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  const now = vi.spyOn(performance, "now");
  clock += 1_000;
  now.mockReturnValue(clock);

  if (when === WHEN.BEFORE_THE_OPEN) drawScoped(surface, drawn, hidden);
  clock += 1_000;
  now.mockReturnValue(clock);
  const page = opened(SURFACE_KIND.TASK);
  assert.ok(page !== undefined);
  clock += 1_000;
  now.mockReturnValue(clock);

  if (when === WHEN.DURING_THE_OPEN) drawScoped(surface, drawn, hidden);
  endSurfaceOpen(page, 1);

  assert.equal(spans[0]?.attributes()?.[SURFACE_OPEN_ATTRIBUTE.PLACEHOLDER], placeholder);
});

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
