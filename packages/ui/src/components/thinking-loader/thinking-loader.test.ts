// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { ThinkingLoader } from "./thinking-loader.js";

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

test("a loader walks its phases, holds the last, and says how long it took once done", () => {
  vi.useFakeTimers();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  const spoken = () =>
    [...container.querySelectorAll("[data-text]")].map((label) => label.textContent).join();

  const draw = (done: boolean) =>
    act(() =>
      root.render(
        createElement(ThinkingLoader, { phases: ["Thinking", "Reading"], interval: 1000, done }),
      ),
    );

  draw(false);
  expect(spoken()).toBe("Thinking");
  const status = container.querySelector('[role="status"]');
  expect(status?.getAttribute("aria-live")).toBe("polite");

  act(() => vi.advanceTimersByTime(1000));
  expect(spoken()).toBe("Reading");

  act(() => vi.advanceTimersByTime(5000));
  expect(spoken()).toBe("Reading");

  draw(true);
  expect(spoken()).toBe("Thought for 6s");

  draw(false);
  expect(spoken()).toBe("Thinking");

  act(() => root.unmount());
});
