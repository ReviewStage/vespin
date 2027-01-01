import {
  PRODUCT_EVENT,
  PRODUCT_PUSH_ACTION,
  PRODUCT_PUSH_KIND,
  PRODUCT_PUSH_LAUNCH,
  productEventFromWire,
} from "@repo/features/analytics";
import {
  INBOX_PUSH_ACTION,
  type InboxPush,
  inboxPushResponseOf,
  PUSH_KIND,
} from "@repo/features/inbox-push-wire";
import { act, createElement } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LAUNCH_PHASE, launchStartedAt, noteLaunchPhaseAt } from "./launch-phases.js";
import {
  beginPushOpen,
  cancelPushOpen,
  movePushOpen,
  PUSH_OPEN_CAP_MS,
  type PushOpenEnd,
  pushActionOf,
  pushOpenCounted,
  pushTapCounted,
  pushTappedAt,
  usePushOpenReady,
} from "./push-open.js";
import { SURFACE_OPEN_STATUS } from "./surface-open-span.js";

const DEFAULT_ACTION = "expo.modules.notifications.actions.DEFAULT";

const SECRET = "secret";

const THREAD = `/agents/${SECRET}-agent/thread/${SECRET}-root`;

const TAP = {
  kind: PRODUCT_PUSH_KIND.POST,
  launch: PRODUCT_PUSH_LAUNCH.WARM,
  action: PRODUCT_PUSH_ACTION.TAP,
} as const;

const POST: InboxPush = {
  kind: PUSH_KIND.POST,
  itemId: `${SECRET}-item`,
  messageId: `${SECRET}-message`,
  agentId: `${SECRET}-agent`,
  revision: 1,
  options: [`${SECRET}-option`],
};

const REMINDER: InboxPush = {
  kind: PUSH_KIND.REMINDER,
  laterItemId: `${SECRET}-later`,
  itemId: `${SECRET}-item`,
  messageId: `${SECRET}-message`,
};

let ends: PushOpenEnd[] = [];
let frames = new Map<number, () => void>();
let frameIds = 0;
let mounted: ReactTestRenderer[] = [];
let heard = new Set<(state: AppStateStatus) => void>();

const hear = (state: AppStateStatus) => {
  for (const listener of [...heard]) listener(state);
};

const drawFrame = () =>
  act(() => {
    const due = [...frames.values()];
    frames.clear();

    for (const frame of due) frame();
  });

const begin = (route = `/(agents)${THREAD}?message=${SECRET}`) => {
  const startedAt = Date.now();
  act(() => beginPushOpen({ ...TAP, startedAt, route }, (end) => ends.push(end)));

  return startedAt;
};

interface Shown {
  readonly route: string;
  readonly focused: boolean;
  readonly ready: boolean;
}

function Target({ route, focused, ready }: Shown) {
  usePushOpenReady(route, focused, ready);

  return null;
}

function screen(first: Partial<Shown> = {}) {
  let shown: Shown = { route: THREAD, focused: true, ready: true, ...first };
  let root: ReactTestRenderer | undefined;
  act(() => {
    root = create(createElement(Target, shown));
  });

  if (root === undefined) throw new Error("The screen did not mount.");
  const standing = root;
  mounted.push(standing);

  return {
    show: (next: Partial<Shown>) => {
      shown = { ...shown, ...next };
      act(() => standing.update(createElement(Target, shown)));
    },
    leave: () => act(() => standing.unmount()),
  };
}

beforeEach(() => {
  ends = [];
  frames = new Map();
  mounted = [];
  heard = new Set();
  noteLaunchPhaseAt(LAUNCH_PHASE.SCREENS, 0);
  vi.useFakeTimers({
    toFake: ["performance", "Date", "setTimeout", "clearTimeout"],
    now: 1_000_000,
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => {
    frameIds += 1;
    frames.set(frameIds, frame);

    return frameIds;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
    heard.add(listener);

    return { remove: () => heard.delete(listener) };
  });
});

afterEach(() => {
  act(() => {
    for (const root of mounted) root.unmount();
    cancelPushOpen();
  });
  expect(vi.getTimerCount()).toBe(0);
  expect(heard.size).toBe(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("times a tap to the first frame after its own screen has content, once", () => {
  const other = screen({ route: `/agents/${SECRET}-other` });
  const startedAt = begin();
  drawFrame();
  other.show({ focused: false });
  const target = screen({ ready: false });
  vi.advanceTimersByTime(600);
  drawFrame();
  expect(ends).toEqual([]);
  target.show({ ready: true });
  vi.advanceTimersByTime(40);
  drawFrame();
  target.leave();
  drawFrame();
  hear("background");
  vi.advanceTimersByTime(PUSH_OPEN_CAP_MS);

  expect(ends).toEqual([
    { ...TAP, startedAt, endedAt: startedAt + 640, status: SURFACE_OPEN_STATUS.OK },
  ]);
  expect(ends.map(pushOpenCounted)).toMatchObject([{ push_ready_ms: 600 }]);
});

it("ends on the screen already standing, and on the one a redirect leads to", () => {
  screen();
  begin();
  drawFrame();
  const inbox = `/inbox/${SECRET}-item`;
  begin(inbox);
  const first = screen({ route: inbox, ready: false });
  act(() => movePushOpen(inbox, `${THREAD}?message=${SECRET}`));
  first.leave();
  drawFrame();

  expect(ends.map(({ status }) => status)).toEqual([
    SURFACE_OPEN_STATUS.OK,
    SURFACE_OPEN_STATUS.OK,
  ]);
});

it("keeps timing when a second screen of the same page takes over", () => {
  const under = screen({ ready: false });
  begin();
  under.show({ focused: false });
  const over = screen({ ready: false });
  drawFrame();
  expect(ends).toEqual([]);
  over.show({ ready: true });
  drawFrame();

  expect(ends).toMatchObject([{ status: SURFACE_OPEN_STATUS.OK }]);
});

it.each([
  ["the app leaves", () => hear("background")],
  ["the account signs out", () => act(cancelPushOpen)],
  ["another notification is tapped", () => void begin(`/agents/${SECRET}-next`)],
])("cancels when %s before the screen is ready", (_when, interrupt) => {
  const startedAt = begin();
  screen({ ready: false });
  vi.advanceTimersByTime(200);
  interrupt();

  expect(ends).toEqual([
    { ...TAP, startedAt, endedAt: startedAt + 200, status: SURFACE_OPEN_STATUS.CANCELED },
  ]);
  expect(ends.map(pushOpenCounted)).toEqual([pushTapCounted(TAP)]);
});

it("cancels when the member leaves the screen before it is ready", () => {
  begin();
  screen({ ready: false }).leave();
  drawFrame();

  expect(ends).toMatchObject([{ status: SURFACE_OPEN_STATUS.CANCELED }]);
});

it("ends at the cap when the screen is never ready, even when the timer fires late", () => {
  const startedAt = begin();
  vi.setSystemTime(startedAt + PUSH_OPEN_CAP_MS + 60_000);
  hear("background");
  const second = begin();
  act(() => vi.advanceTimersByTime(PUSH_OPEN_CAP_MS));

  expect(ends).toMatchObject(
    [startedAt, second].map((at) => ({
      startedAt: at,
      endedAt: at + PUSH_OPEN_CAP_MS,
      status: SURFACE_OPEN_STATUS.DEADLINE_EXCEEDED,
    })),
  );
  expect(ends.map(pushOpenCounted)).toEqual([pushTapCounted(TAP), pushTapCounted(TAP)]);
});

it("starts a cold open at launch, and a warm one at the return that led to it", () => {
  const now = Date.now();
  const back = { returns: 1, awayMs: 20_000, sinceMs: 300 };
  // SAFETY: React Native's `performance` carries `rnStartupTiming`, which Node's lacks.
  Object.assign(performance, { rnStartupTiming: { startTime: performance.now() - 1_200 } });

  expect(launchStartedAt()).toBe(now - 1_200);
  expect(pushTappedAt(PRODUCT_PUSH_LAUNCH.COLD, back)).toBe(now - 1_200);
  expect(pushTappedAt(PRODUCT_PUSH_LAUNCH.WARM, back)).toBe(now - 300);
  expect(pushTappedAt(PRODUCT_PUSH_LAUNCH.WARM, { ...back, sinceMs: 90_000 })).toBe(now);
  expect(pushTappedAt(PRODUCT_PUSH_LAUNCH.WARM, null)).toBe(now);
});

it.each([
  [POST, DEFAULT_ACTION, undefined, PRODUCT_PUSH_ACTION.TAP],
  [POST, "0", undefined, PRODUCT_PUSH_ACTION.CHOOSE],
  [POST, INBOX_PUSH_ACTION.REPLY, `${SECRET} words`, PRODUCT_PUSH_ACTION.REPLY],
  [POST, INBOX_PUSH_ACTION.REPLY, " ", PRODUCT_PUSH_ACTION.REPLY],
  [POST, INBOX_PUSH_ACTION.MARK_DONE, undefined, PRODUCT_PUSH_ACTION.MARK_DONE],
  [
    REMINDER,
    INBOX_PUSH_ACTION.REMINDER_SNOOZE_1H,
    undefined,
    PRODUCT_PUSH_ACTION.REMINDER_SNOOZE_1H,
  ],
  [REMINDER, INBOX_PUSH_ACTION.REMINDER_DONE, undefined, PRODUCT_PUSH_ACTION.REMINDER_DONE],
  [REMINDER, `${SECRET}-unknown`, undefined, PRODUCT_PUSH_ACTION.TAP],
])(
  "counts a %o pressed with %s as a closed action and nothing it says",
  (push, id, text, action) => {
    const press = inboxPushResponseOf(push, {
      actionId: id,
      ...(text === undefined ? undefined : { text }),
    })?.press;

    for (const launch of Object.values(PRODUCT_PUSH_LAUNCH)) {
      const tap = { ...TAP, launch, action: pushActionOf(id, press) };
      act(() =>
        beginPushOpen({ ...tap, startedAt: Date.now(), route: THREAD }, (end) => ends.push(end)),
      );
      const standing = screen();
      drawFrame();
      standing.leave();
      const ended = ends.at(-1);

      if (ended === undefined) throw new Error("The open did not end.");
      const properties = pushOpenCounted(ended);
      expect(properties).toEqual({
        push_kind: TAP.kind,
        push_launch: launch,
        push_action: action,
        push_ready_ms: 0,
      });
      const event = { name: PRODUCT_EVENT.PUSH_OPEN, at: 1, properties };
      expect(productEventFromWire(event)).toEqual(event);
      expect(JSON.stringify(ended)).not.toContain(SECRET);
    }
  },
);
