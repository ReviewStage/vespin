// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { showsInReplay } from "../../session-replay-marks.js";
import { LiveStatus } from "./live-status.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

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
  expect(words.some(showsInReplay)).toBe(false);
  expect(showsInReplay(container.querySelector("time"))).toBe(true);
});
