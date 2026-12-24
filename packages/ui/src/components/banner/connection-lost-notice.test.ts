// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { TimeTicks } from "../time/time-clock.js";
import { ConnectionLostNotice } from "./connection-lost-notice.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const OPENED_AT = Date.UTC(2026, 11, 7, 12, 0, 0);

const MINUTE_MS = 60_000;

afterEach(() => {
  vi.useRealTimers();
});

test("a mounted notice moves on from Back now as the minute passes", async () => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(OPENED_AT);
  const container = document.createElement("div");
  const root = createRoot(container);
  const notice = { provider: "Anthropic", restoredAt: OPENED_AT + 1000 } as const;

  await act(async () => {
    root.render(createElement(TimeTicks, null, createElement(ConnectionLostNotice, { notice })));
    await vi.advanceTimersByTimeAsync(0);
  });

  expect(container.textContent).toContain("Back now");

  await act(async () => {
    await vi.advanceTimersByTimeAsync(MINUTE_MS);
  });

  expect(container.textContent).toContain("Back at");

  act(() => root.unmount());
});
