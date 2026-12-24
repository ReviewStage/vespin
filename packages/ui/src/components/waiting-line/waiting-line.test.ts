// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { WaitingLine } from "./waiting-line.js";

afterEach(() => {
  document.body.innerHTML = "";
});

test("a wait says each phase once as its words roll, and draws its check once done", () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  const draw = (words: string, done = false) =>
    act(() => root.render(createElement(WaitingLine, { quiet: true, done, children: words })));

  draw("Getting a code");
  const line = container.querySelector('[role="status"]');
  expect(line?.textContent).toBe("Getting a code");
  expect(container.querySelector("path")).toBeNull();

  draw("Waiting for the other site");
  expect(container.querySelector('[role="status"]')).toBe(line);
  expect(line?.textContent).toBe("Waiting for the other site");

  draw("Connected", true);
  expect(line?.textContent).toBe("Connected");
  expect(container.querySelector("path")).not.toBeNull();

  act(() => root.unmount());
});
