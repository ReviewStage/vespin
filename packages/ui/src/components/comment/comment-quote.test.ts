// @vitest-environment jsdom

import { act, createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { mount } from "../../testing/mount.js";
import { relayout } from "../../testing/resize-observer.js";
import { CommentQuote } from "./comment-quote.js";

const QUOTE =
  "Docker keeps its images and volumes on the sandbox's root disk, and a sandbox is remade from the image after every idle, so the stack is pulled and seeded again on every wake.";

afterEach(() => {
  vi.restoreAllMocks();
});

function fold(container: HTMLElement): HTMLButtonElement | undefined {
  return [...container.querySelectorAll("button")].find((button) =>
    button.hasAttribute("aria-expanded"),
  );
}

test("a quote cut short at three lines offers Show more, which unfolds it whole", () => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(120);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(60);
  const container = mount(createElement(CommentQuote, { words: QUOTE }));
  act(() => relayout());
  const more = fold(container);
  expect(more?.textContent).toBe("Show more");
  expect(more?.getAttribute("aria-expanded")).toBe("false");
  act(() => more?.click());
  expect(fold(container)?.textContent).toBe("Show less");
  expect(fold(container)?.getAttribute("aria-expanded")).toBe("true");
});

test("a quote that fits its three lines offers no fold", () => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(60);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(60);
  const container = mount(createElement(CommentQuote, { words: "single-use link" }));
  act(() => relayout());
  expect(fold(container)).toBeUndefined();
});
