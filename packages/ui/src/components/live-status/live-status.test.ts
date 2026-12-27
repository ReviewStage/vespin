// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { LiveStatus } from "./live-status.js";

const masked = (element: Element | null) =>
  element !== null && element.closest(`.${REPLAY_PRIVATE}`) !== null;

test("a flip says the new words once to a reader while the old ones leave", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  onTestFinished(() => act(() => root.unmount()));

  act(() => root.render(createElement(LiveStatus, { words: "Planning the next steps…" })));
  act(() => root.render(createElement(LiveStatus, { words: "Running the tests…" })));

  expect(container.textContent).toContain("Planning the next steps…");

  for (const drawn of container.querySelectorAll("[aria-hidden]")) drawn.remove();

  expect(container.textContent).toBe("Running the tests…");
});

test("a replay masks the words and shows the elapsed time beside them", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  onTestFinished(() => act(() => root.unmount()));

  act(() =>
    root.render(
      createElement(LiveStatus, { words: "Running the tests…", after: createElement("time") }),
    ),
  );

  const words = [...container.querySelectorAll("*")].filter(
    (element) => element.childElementCount === 0 && element.textContent === "Running the tests…",
  );

  expect(words.length).toBeGreaterThan(0);
  expect(words.every(masked)).toBe(true);
  expect(masked(container.querySelector("time"))).toBe(false);
});
