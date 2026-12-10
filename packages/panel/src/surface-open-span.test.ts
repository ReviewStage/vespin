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
import { KeptPane, PlaceholderScope, Skeleton, SPINNER_MEANS, Spinner } from "@repo/ui";
import { act, createElement, Fragment, type ReactNode } from "react";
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

const DRAWS = {
  SKELETON: "skeleton",
  SPINNER: "spinner",
  PROGRESS: "progress",
} as const;

type Draws = (typeof DRAWS)[keyof typeof DRAWS];

const STANDS = {
  ABSENT: "absent",
  SHOWN: "shown",
  HIDDEN: "hidden",
  SHOWN_TWICE: "shown-twice",
} as const;

type Stands = (typeof STANDS)[keyof typeof STANDS];

type ScopedSurface = typeof SURFACE_KIND.TASK | typeof SURFACE_KIND.SIDEBAR;

const SCOPED = {
  [SURFACE_KIND.TASK]: [SURFACE_KIND.TASK],
  [SURFACE_KIND.SIDEBAR]: [SURFACE_KIND.SIDEBAR],
} as const satisfies Record<ScopedSurface, readonly ScopedSurface[]>;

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

function placeholderOf(drawn: Draws): ReactNode {
  if (drawn === DRAWS.SKELETON) return createElement(Skeleton);

  const means = drawn === DRAWS.SPINNER ? SPINNER_MEANS.LOADING : SPINNER_MEANS.PROGRESS;

  return createElement(Spinner, { label: "Reading", delay: false, means });
}

function placedOf(drawn: Draws, stands: Stands): ReactNode {
  if (stands === STANDS.ABSENT) return null;

  const first = createElement(Fragment, { key: "first" }, placeholderOf(drawn));

  if (stands !== STANDS.SHOWN_TWICE) return [first];

  return [first, createElement(Fragment, { key: "second" }, placeholderOf(drawn))];
}

function standScoped(surface: ScopedSurface, drawn: Draws, stands: Stands) {
  if (root === undefined) {
    const host = window.document.createElement("div");
    window.document.body.append(host);
    root = createRoot(host);
  }

  const scoped = createElement(PlaceholderScope, {
    surfaces: SCOPED[surface],
    children: placedOf(drawn, stands),
  });

  act(() =>
    root?.render(createElement(KeptPane, { shown: stands !== STANDS.HIDDEN, children: scoped })),
  );
}

test.each([
  {
    name: "a skeleton the task's own scope draws during the open reads as a skeleton",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.SKELETON,
    before: [],
    during: STANDS.SHOWN,
    placeholder: SURFACE_PLACEHOLDER.SKELETON,
  },
  {
    name: "a spinner the task's own scope draws during the open reads as a spinner",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.SPINNER,
    before: [],
    during: STANDS.SHOWN,
    placeholder: SURFACE_PLACEHOLDER.SPINNER,
  },
  {
    name: "a spinner showing progress the task's scope draws during the open reads as none",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.PROGRESS,
    before: [],
    during: STANDS.SHOWN,
    placeholder: SURFACE_PLACEHOLDER.NONE,
  },
  {
    name: "a skeleton another surface draws during the open reads as none",
    surface: SURFACE_KIND.SIDEBAR,
    drawn: DRAWS.SKELETON,
    before: [],
    during: STANDS.SHOWN,
    placeholder: SURFACE_PLACEHOLDER.NONE,
  },
  {
    name: "a skeleton the task's scope draws in a hidden kept pane reads as none",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.SKELETON,
    before: [],
    during: STANDS.HIDDEN,
    placeholder: SURFACE_PLACEHOLDER.NONE,
  },
  {
    name: "a skeleton the task's scope drew and took down before the open reads as none",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.SKELETON,
    before: [STANDS.SHOWN, STANDS.ABSENT],
    during: STANDS.ABSENT,
    placeholder: SURFACE_PLACEHOLDER.NONE,
  },
  {
    name: "a skeleton drawn before the open and still standing in it reads as a skeleton",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.SKELETON,
    before: [STANDS.SHOWN],
    during: STANDS.SHOWN,
    placeholder: SURFACE_PLACEHOLDER.SKELETON,
  },
  {
    name: "a skeleton the page left behind takes down during the open reads as none",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.SKELETON,
    before: [STANDS.SHOWN],
    during: STANDS.ABSENT,
    placeholder: SURFACE_PLACEHOLDER.NONE,
  },
  {
    name: "a skeleton the open's own first commit drew, gone by its end, reads as a skeleton",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.SKELETON,
    before: [STANDS.SHOWN],
    lead: 10,
    during: STANDS.ABSENT,
    placeholder: SURFACE_PLACEHOLDER.SKELETON,
  },
  {
    name: "a second skeleton going up during the open beside one already standing, both gone by its end, reads as a skeleton",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.SKELETON,
    before: [STANDS.SHOWN],
    during: STANDS.SHOWN_TWICE,
    after: [STANDS.ABSENT],
    placeholder: SURFACE_PLACEHOLDER.SKELETON,
  },
  {
    name: "a skeleton in a kept pane the open brings on screen reads as a skeleton",
    surface: SURFACE_KIND.TASK,
    drawn: DRAWS.SKELETON,
    before: [STANDS.HIDDEN],
    during: STANDS.SHOWN,
    placeholder: SURFACE_PLACEHOLDER.SKELETON,
  },
] as const satisfies readonly {
  name: string;
  surface: ScopedSurface;
  drawn: Draws;
  before: readonly Stands[];
  lead?: number;
  during: Stands;
  after?: readonly Stands[];
  placeholder: SurfacePlaceholder;
}[])("$name", (row) => {
  const { surface, drawn, before, during, placeholder } = row;
  const spans: PanelSpan[] = [];
  uninstall = installSurfaceOpenRecorder((span) => spans.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  const now = vi.spyOn(performance, "now");

  const tick = (by = 1_000) => {
    clock += by;
    now.mockReturnValue(clock);
  };

  for (const stands of before) {
    tick();
    standScoped(surface, drawn, stands);
  }

  tick("lead" in row ? row.lead : undefined);
  const page = opened(SURFACE_KIND.TASK);
  assert.ok(page !== undefined);
  tick("lead" in row ? row.lead : undefined);
  standScoped(surface, drawn, during);

  for (const stands of "after" in row ? row.after : []) {
    tick();
    standScoped(surface, drawn, stands);
  }

  tick();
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
