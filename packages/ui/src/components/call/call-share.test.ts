// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test } from "vitest";
import { CALL_CARD_SURFACE, CallCard, type CallCardSurface } from "./call-card.js";
import {
  CALL_SHARE_LABEL,
  CALL_SHARE_STATE,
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

const SAFARI = { name: "Safari", preview: undefined } as const;

function stay(): void {}

function card(share: CallShare, surface: CallCardSurface): void {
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

test("the share control shares when idle, and while sharing is pressed, names what is shared, and stops", () => {
  const heard: string[] = [];
  card(
    { state: CALL_SHARE_STATE.IDLE, onShare: () => heard.push("share") },
    CALL_CARD_SURFACE.SIDEBAR,
  );
  act(() => labeled(CALL_SHARE_LABEL.SHARE)?.click());
  expect(heard).toEqual(["share"]);

  card(
    { state: CALL_SHARE_STATE.SHARING, source: SAFARI, onStop: () => heard.push("stop") },
    CALL_CARD_SURFACE.SIDEBAR,
  );
  expect(document.body.textContent).toContain("Sharing Safari");
  const stop = labeled(CALL_SHARE_LABEL.STOP) ?? expect.fail("no stop control");
  expect(stop.getAttribute("aria-pressed")).toBe("true");
  act(() => stop.click());
  expect(heard).toEqual(["share", "stop"]);
});
