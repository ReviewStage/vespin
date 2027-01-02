import { PRODUCT_KEY_SURFACE } from "@repo/features/analytics";
import { AppState, type AppStateStatus, Keyboard, type KeyboardEvent } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KEYBOARD_WAIT_MS, type KeyboardOpen, keyboardOpens } from "./keyboard-opens.js";

const AGENT = { surface: PRODUCT_KEY_SURFACE.AGENT };
const REPLY = { surface: PRODUCT_KEY_SURFACE.THREAD_REPLY };

const STANDING: KeyboardEvent = {
  duration: 250,
  easing: "keyboard",
  startCoordinates: { screenX: 0, screenY: 850, width: 400, height: 350 },
  endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 350 },
  isEventFromThisApp: true,
};

const shownHeard = new Set<() => void>();
const stateHeard = new Set<(state: AppStateStatus) => void>();

let opens: KeyboardOpen[] = [];
let noteFocus = keyboardOpens(() => undefined);

function heardIn<Listener>(listeners: Set<Listener>, listener: Listener) {
  listeners.add(listener);

  return { remove: () => void listeners.delete(listener) };
}

function keyboardShows(): void {
  for (const heard of [...shownHeard]) heard();
}

function appTurns(state: AppStateStatus): void {
  for (const heard of [...stateHeard]) heard(state);
}

function expectNothingPending(): void {
  expect(vi.getTimerCount()).toBe(0);
  expect(shownHeard.size).toBe(0);
  expect(stateHeard.size).toBe(0);
}

beforeEach(() => {
  opens = [];
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  vi.spyOn(Keyboard, "isVisible").mockReturnValue(false);
  vi.spyOn(Keyboard, "addListener").mockImplementation((_event, listener) =>
    heardIn(shownHeard, () => listener(STANDING)),
  );
  vi.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) =>
    heardIn(stateHeard, listener),
  );
  noteFocus = keyboardOpens((open) => opens.push(open));
});

afterEach(() => {
  shownHeard.clear();
  stateHeard.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("times a field's focus, from when iOS gave it, to the keyboard standing, once", () => {
  const at = performance.now();
  vi.advanceTimersByTime(40);
  noteFocus(true, at, AGENT);
  vi.advanceTimersByTime(280);
  keyboardShows();
  keyboardShows();

  expect(opens).toEqual([{ at, ms: 320, field: AGENT }]);
  expectNothingPending();
});

it("times nothing where the keyboard already stands", () => {
  vi.mocked(Keyboard.isVisible).mockReturnValue(true);
  noteFocus(true, performance.now(), AGENT);
  expectNothingPending();
  keyboardShows();

  expect(opens).toEqual([]);
});

it.each([
  ["the field loses focus", () => noteFocus(false, performance.now(), AGENT)],
  ["the app leaves for the background", () => appTurns("background")],
  ["the keyboard never comes", () => void vi.advanceTimersByTime(KEYBOARD_WAIT_MS)],
])("drops the wait once %s", (_when, happens) => {
  noteFocus(true, performance.now(), AGENT);
  happens();
  expectNothingPending();
  keyboardShows();

  expect(opens).toEqual([]);
});

it("keeps the newer field's wait when the older one's blur comes after its focus", () => {
  noteFocus(true, performance.now(), AGENT);
  vi.advanceTimersByTime(100);
  const at = performance.now();
  noteFocus(true, at, REPLY);
  noteFocus(false, at, AGENT);
  vi.advanceTimersByTime(250);
  keyboardShows();

  expect(opens).toEqual([{ at, ms: 250, field: REPLY }]);
  expectNothingPending();
});
