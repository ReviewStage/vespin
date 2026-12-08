// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { KeptPane } from "../kept-pane/kept-pane.js";
import { TimeTicks, useMinute } from "./time-clock.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const OPENED_AT = Date.UTC(2026, 11, 7, 12, 0, 0);

const MINUTE_MS = 60_000;

function MinuteWords(): ReactNode {
  return String(useMinute());
}

function pageHolding(shown: boolean): ReactNode {
  return createElement(
    TimeTicks,
    null,
    createElement(KeptPane, { shown, children: createElement(MinuteWords) }),
  );
}

afterEach(() => {
  vi.useRealTimers();
});

test("a hidden kept page's clock holds while hidden and catches up when shown", async () => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(OPENED_AT);
  const container = document.createElement("div");
  const root = createRoot(container);

  await act(async () => {
    root.render(pageHolding(false));
    await vi.advanceTimersByTimeAsync(0);
  });
  const hiddenAt = container.textContent;

  await act(async () => {
    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    root.render(pageHolding(false));
  });

  assert.equal(container.textContent, hiddenAt);

  await act(async () => {
    root.render(pageHolding(true));
    await vi.advanceTimersByTimeAsync(0);
  });

  assert.equal(container.textContent, String(OPENED_AT + MINUTE_MS));

  act(() => root.unmount());
});
