// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { CommentQuote } from "./comment-quote.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const QUOTE =
  "Docker keeps its images and volumes on the sandbox's root disk, and a sandbox is remade from the image after every idle, so the stack is pulled and seeded again on every wake.";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function standInResizeObserver(): () => void {
  const watching = new Set<() => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      readonly #callback: () => void;
      constructor(callback: () => void) {
        this.#callback = callback;
      }
      observe(): void {
        watching.add(this.#callback);
      }
      unobserve(): void {}
      disconnect(): void {
        watching.delete(this.#callback);
      }
    },
  );

  return () => {
    for (const callback of [...watching]) callback();
  };
}

function draw(element: React.ReactElement): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));

  return container;
}

function fold(container: HTMLElement): HTMLButtonElement | undefined {
  return [...container.querySelectorAll("button")].find((button) =>
    button.hasAttribute("aria-expanded"),
  );
}

test("a quote cut short at three lines offers Show more, which unfolds it whole", () => {
  const resized = standInResizeObserver();
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(120);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(60);
  const container = draw(createElement(CommentQuote, { words: QUOTE }));
  act(() => resized());
  const more = fold(container);
  expect(more?.textContent).toBe("Show more");
  expect(more?.getAttribute("aria-expanded")).toBe("false");
  act(() => more?.click());
  expect(fold(container)?.textContent).toBe("Show less");
  expect(fold(container)?.getAttribute("aria-expanded")).toBe("true");
});

test("a quote that fits its three lines offers no fold", () => {
  const resized = standInResizeObserver();
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(60);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(60);
  const container = draw(createElement(CommentQuote, { words: "single-use link" }));
  act(() => resized());
  expect(fold(container)).toBeUndefined();
});
