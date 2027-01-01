import { PRODUCT_EVENT, productEventFromWire } from "@repo/features/analytics";
import { AppState, type AppStateStatus } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  type ScreenTransition,
  type StackRoutes,
  TRANSITION_CAP_MS,
  transitionWatch,
} from "./transition-watch.js";

const TABS = { key: "tabs-1", name: "(tabs)" };
const SETTINGS = { key: "settings-1", name: "settings" };
const HOME = { key: "home-1", name: "agents/index" };
const AGENT = { key: "agent-4b1c6f0e", name: "agents/[id]/index" };
const THREAD = { key: "thread-9e1f", name: "agents/[id]/thread/[root]" };

let counted: ScreenTransition[] = [];
let hear: (state: AppStateStatus) => void = () => undefined;
let removed = 0;
let watch: ReturnType<typeof transitionWatch>;
let stop: () => void = () => undefined;

function stackOf(...routes: StackRoutes["routes"]): StackRoutes {
  return { index: routes.length - 1, routes };
}

function openSettings(ms = 500): StackRoutes {
  const over = stackOf(TABS, SETTINGS);
  watch.routesChanged(stackOf(TABS));
  watch.routesChanged(over);
  watch.started(SETTINGS.key, false, over);
  vi.advanceTimersByTime(ms);
  watch.ended(SETTINGS.key, false);

  return over;
}

function startSwipe(): StackRoutes {
  const stack = stackOf(HOME, AGENT);
  watch.routesChanged(stack);
  watch.started(AGENT.key, true, stack);
  watch.started(HOME.key, false, stack);

  return stack;
}

beforeEach(() => {
  counted = [];
  removed = 0;
  vi.useFakeTimers({ toFake: ["performance", "Date", "setTimeout", "clearTimeout"] });
  vi.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
    hear = listener;

    return {
      remove: () => {
        removed += 1;
      },
    };
  });
  watch = transitionWatch(new Set([SETTINGS.name]), (transition) => counted.push(transition));
  stop = watch.watch();
});

afterEach(() => {
  stop();
  expect(vi.getTimerCount()).toBe(0);
  expect(removed).toBe(1);
  vi.useRealTimers();
  vi.restoreAllMocks();

  for (const properties of counted) {
    const event = { name: PRODUCT_EVENT.SCREEN_TRANSITION, at: 1, properties };
    expect(productEventFromWire(event)).toEqual(event);
    expect(JSON.stringify(properties)).not.toMatch(/4b1c6f0e|9e1f/u);
  }
});

it("times a sheet's open, and its close by the app until the stack has settled", () => {
  openSettings(520);
  watch.stackSettled();
  watch.routesChanged(stackOf(TABS));
  vi.advanceTimersByTime(410);
  watch.stackSettled();

  const place = { screen: "/settings", surface: "settings", transition_outcome: "completed" };
  expect(counted).toEqual([
    { ...place, transition_kind: "sheet_open", transition_ms: 500 },
    { ...place, transition_kind: "sheet_close", transition_ms: 400 },
  ]);
});

it("times a sheet swiped away to when it was hidden, once", () => {
  const over = openSettings();
  watch.started(SETTINGS.key, true, over);
  vi.advanceTimersByTime(300);
  watch.ended(SETTINGS.key, true);
  vi.advanceTimersByTime(200);
  watch.routesChanged(stackOf(TABS));
  watch.stackSettled();

  expect(counted.slice(1)).toMatchObject([
    { transition_kind: "sheet_close", transition_outcome: "completed", transition_ms: 300 },
  ]);
});

it("counts a sheet let go of as a canceled close, whether or not UIKit called the drag interactive", () => {
  const over = openSettings();
  watch.started(SETTINGS.key, true, over);
  watch.gestureCanceled(SETTINGS.key);
  watch.started(SETTINGS.key, true, over);
  watch.started(SETTINGS.key, false, over);
  watch.ended(SETTINGS.key, false);

  const canceled = { transition_kind: "sheet_close", transition_outcome: "canceled" };
  expect(counted.slice(1)).toMatchObject([canceled, canceled]);
});

it("counts neither a close nor an open for a sheet something else covered and uncovered", () => {
  const over = openSettings();
  watch.started(SETTINGS.key, true, over);
  watch.ended(SETTINGS.key, true);
  vi.advanceTimersByTime(TRANSITION_CAP_MS);
  watch.started(SETTINGS.key, false, over);
  watch.ended(SETTINGS.key, false);

  expect(counted).toHaveLength(1);
});

it("counts a sheet closed before it finished opening as a canceled open and a close", () => {
  const over = stackOf(TABS, SETTINGS);
  watch.routesChanged(over);
  watch.started(SETTINGS.key, false, over);
  watch.routesChanged(stackOf(TABS));
  watch.stackSettled();

  expect(counted).toMatchObject([
    { transition_kind: "sheet_open", transition_outcome: "canceled" },
    { transition_kind: "sheet_close", transition_outcome: "completed" },
  ]);
});

it("counts a back swipe let go of as canceled, and the next that goes through as completed", () => {
  startSwipe();
  vi.advanceTimersByTime(210);
  watch.gestureCanceled(AGENT.key);
  startSwipe();
  vi.advanceTimersByTime(350);
  watch.routesChanged(stackOf(HOME));
  watch.ended(AGENT.key, true);

  const place = { transition_kind: "back", screen: "/agents/[id]", surface: "agent" };
  expect(counted).toEqual([
    { ...place, transition_outcome: "canceled", transition_ms: 200 },
    { ...place, transition_outcome: "completed", transition_ms: 300 },
  ]);
});

it("counts nothing for a push, a tab switch, or a page the app closed itself", () => {
  const two = stackOf(HOME, AGENT);
  const three = stackOf(HOME, AGENT, THREAD);
  watch.routesChanged(two);
  watch.routesChanged(three);
  watch.started(AGENT.key, true, three);
  watch.started(THREAD.key, false, three);
  watch.ended(AGENT.key, true);
  watch.ended(THREAD.key, false);
  watch.started(THREAD.key, true, three);
  vi.advanceTimersByTime(TRANSITION_CAP_MS);
  watch.routesChanged(two);
  watch.started(AGENT.key, false, two);
  watch.ended(AGENT.key, false);

  expect(counted).toEqual([]);
});

it("counts a transition that never ends as stalled at the cap, and never again when it ends late", () => {
  startSwipe();
  vi.advanceTimersByTime(TRANSITION_CAP_MS - 1);
  expect(counted).toEqual([]);
  vi.advanceTimersByTime(1);
  watch.routesChanged(stackOf(HOME));
  watch.ended(AGENT.key, true);

  const over = stackOf(TABS, SETTINGS);
  watch.routesChanged(over);
  watch.started(SETTINGS.key, false, over);
  vi.advanceTimersByTime(TRANSITION_CAP_MS);
  watch.ended(SETTINGS.key, false);
  watch.routesChanged(stackOf(TABS));
  vi.advanceTimersByTime(TRANSITION_CAP_MS);
  watch.stackSettled();

  const stalled = { transition_outcome: "stalled", transition_ms: TRANSITION_CAP_MS };
  expect(counted).toMatchObject([
    { ...stalled, transition_kind: "back" },
    { ...stalled, transition_kind: "sheet_open" },
    { ...stalled, transition_kind: "sheet_close" },
  ]);
});

it("counts nothing the background cut short, and leaves no timer when it stops", () => {
  startSwipe();
  hear("background");
  watch.routesChanged(stackOf(HOME));
  hear("active");
  startSwipe();
  stop();
  removed -= 1;
  vi.advanceTimersByTime(TRANSITION_CAP_MS);

  expect(counted).toEqual([]);
});
