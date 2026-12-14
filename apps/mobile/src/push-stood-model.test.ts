import { describe, expect, it } from "vitest";
import { type PushTransitionEvents, scheduleAfterPushTransition } from "./push-stood-model.js";

function fakeTransitionEvents() {
  let startListener: ((closing: boolean) => void) | undefined;
  let endListener: ((closing: boolean) => void) | undefined;
  let interactionCallback: (() => void) | undefined;
  let timeoutCallback: (() => void) | undefined;
  let timeoutMs: number | undefined;
  const disposed = { start: false, end: false, interactions: false, timeout: false };

  const events: PushTransitionEvents = {
    onStart: (listener) => {
      startListener = listener;

      return () => {
        disposed.start = true;
        startListener = undefined;
      };
    },
    onEnd: (listener) => {
      endListener = listener;

      return () => {
        disposed.end = true;
        endListener = undefined;
      };
    },
    afterInteractions: (run) => {
      interactionCallback = run;

      return () => {
        disposed.interactions = true;
        interactionCallback = undefined;
      };
    },
    setTimeout: (run, ms) => {
      timeoutCallback = run;
      timeoutMs = ms;

      return () => {
        disposed.timeout = true;
        timeoutCallback = undefined;
      };
    },
  };

  return {
    events,
    fireStart: (closing: boolean) => startListener?.(closing),
    fireEnd: (closing: boolean) => endListener?.(closing),
    fireInteractions: () => interactionCallback?.(),
    fireTimeout: () => timeoutCallback?.(),
    timeoutMs: () => timeoutMs,
    disposed,
  };
}

describe("scheduleAfterPushTransition", () => {
  it("waits for transitionEnd when a push transition starts", () => {
    const harness = fakeTransitionEvents();
    let settled = 0;

    scheduleAfterPushTransition(harness.events, () => {
      settled += 1;
    });

    harness.fireStart(false);
    harness.fireInteractions();
    expect(settled).toBe(0);

    harness.fireEnd(true);
    expect(settled).toBe(0);

    harness.fireEnd(false);
    expect(settled).toBe(1);
    expect(harness.disposed).toEqual({
      start: true,
      end: true,
      interactions: true,
      timeout: true,
    });
  });

  it("settles after interactions when no push transition runs", () => {
    const harness = fakeTransitionEvents();
    let settled = 0;

    scheduleAfterPushTransition(harness.events, () => {
      settled += 1;
    });

    harness.fireInteractions();
    expect(settled).toBe(1);

    harness.fireEnd(false);
    expect(settled).toBe(1);
  });

  it("falls back if transitionStart fires without a matching transitionEnd", () => {
    const harness = fakeTransitionEvents();
    let settled = 0;

    scheduleAfterPushTransition(
      harness.events,
      () => {
        settled += 1;
      },
      500,
    );

    harness.fireStart(false);
    expect(harness.timeoutMs()).toBe(500);

    harness.fireTimeout();
    expect(settled).toBe(1);
  });

  it("never settles after disposal", () => {
    const harness = fakeTransitionEvents();
    let settled = 0;

    const dispose = scheduleAfterPushTransition(harness.events, () => {
      settled += 1;
    });

    harness.fireStart(false);
    dispose();

    harness.fireEnd(false);
    harness.fireInteractions();
    harness.fireTimeout();
    expect(settled).toBe(0);
  });
});
