// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { CALL_CARD_SURFACE, CallCard, type CallCardSurface } from "./call-card.js";
import {
  CALL_SHARE_LABEL,
  CALL_SHARE_STATE,
  CALL_SHARE_SURFACE,
  type CallShare,
  type CallStatus,
} from "./call-controls.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const roots: Root[] = [];

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
});

const IDLE: CallStatus = { stageWord: undefined, agent: undefined };

const TASK_NAME = "Voice mode for agents";

const SAFARI = { surface: CALL_SHARE_SURFACE.WINDOW, name: "Safari", preview: undefined } as const;

function stay(): void {}

function card(share: CallShare | undefined, surface: CallCardSurface): void {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(CallCard, {
        agent: { name: "Call card", tile: null },
        taskName: TASK_NAME,
        status: IDLE,
        microphone: { muted: false, onPress: stay },
        speaker: { muted: false, onPress: stay },
        share,
        surface,
        onReturn: stay,
        onEnd: stay,
      }),
    ),
  );
}

function labeled(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll("button")].find(
    (each) => each.getAttribute("aria-label") === label,
  );
}

function named(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find((each) => each.textContent === name);

  return found ?? expect.fail(`no ${name} button`);
}

test("a card given no share draws no share control, as before sharing", () => {
  card(undefined, CALL_CARD_SURFACE.SIDEBAR);
  expect(labeled(CALL_SHARE_LABEL.SHARE)).toBeUndefined();
  expect(labeled(CALL_SHARE_LABEL.STOP)).toBeUndefined();
});

test("the share control shares when idle or blocked, and while sharing is pressed and stops", () => {
  const heard: string[] = [];
  card(
    { state: CALL_SHARE_STATE.BLOCKED, onShare: () => heard.push("share"), onOpenSettings: stay },
    CALL_CARD_SURFACE.SIDEBAR,
  );
  act(() => labeled(CALL_SHARE_LABEL.SHARE)?.click());
  expect(heard).toEqual(["share"]);

  card(
    {
      state: CALL_SHARE_STATE.SHARING,
      source: SAFARI,
      onStop: () => heard.push("stop"),
      onChange: () => heard.push("change"),
    },
    CALL_CARD_SURFACE.SIDEBAR,
  );
  const stop = labeled(CALL_SHARE_LABEL.STOP) ?? expect.fail("no stop control");
  expect(stop.getAttribute("aria-pressed")).toBe("true");
  act(() => stop.click());
  act(() => named("Change").click());
  act(() => named("Stop").click());
  expect(heard).toEqual(["share", "stop", "change", "stop"]);
});

test("Screen Recording off asks for it in the card, and Open Settings opens it", () => {
  const heard: string[] = [];
  card(
    {
      state: CALL_SHARE_STATE.BLOCKED,
      onShare: stay,
      onOpenSettings: () => heard.push("settings"),
    },
    CALL_CARD_SURFACE.SIDEBAR,
  );
  expect(document.body.textContent).toContain("Allow Screen Recording to share a window.");
  act(() => named("Open Settings").click());
  expect(heard).toEqual(["settings"]);
});

test("while a share starts, the window's control stops it, as nothing else there can", () => {
  const heard: string[] = [];
  card(
    { state: CALL_SHARE_STATE.STARTING, source: SAFARI, onStop: () => heard.push("stop") },
    CALL_CARD_SURFACE.WINDOW,
  );
  act(() => labeled(CALL_SHARE_LABEL.STOP)?.click());
  expect(heard).toEqual(["stop"]);
});

test("the floating window with Screen Recording off says so in place of the task, and Open Settings opens it", () => {
  const heard: string[] = [];
  card(
    {
      state: CALL_SHARE_STATE.BLOCKED,
      onShare: stay,
      onOpenSettings: () => heard.push("settings"),
    },
    CALL_CARD_SURFACE.WINDOW,
  );
  expect(document.body.textContent).toContain("Screen Recording is off");
  expect(document.body.textContent).not.toContain(TASK_NAME);
  act(() => named("Open Settings").click());
  expect(heard).toEqual(["settings"]);
});

test("the floating window names what is shared in place of the task, and says it is hidden from the share", () => {
  card({ state: CALL_SHARE_STATE.SHARING, source: SAFARI, onStop: stay }, CALL_CARD_SURFACE.WINDOW);
  expect(document.body.textContent).toContain("Sharing Safari");
  expect(document.body.textContent).toContain("Hidden from the share");
  expect(document.body.textContent).not.toContain(TASK_NAME);
});
