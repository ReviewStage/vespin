// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { KeysScene } from "./landing-keys.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root;
let see: (isIntersecting: boolean) => void;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(heard: (entries: readonly { isIntersecting: boolean }[]) => void) {
        see = (isIntersecting) => act(() => heard([{ isIntersecting }]));
      }
      observe(): void {}
      disconnect(): void {}
    },
  );

  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(createElement(KeysScene)));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function names(): (string | null)[] {
  return [...document.querySelectorAll("button")].map((tile) => tile.getAttribute("aria-label"));
}

function count(): string | null | undefined {
  return document.querySelector(".ui-landing-beam-count")?.textContent;
}

test("a press pauses one provider's beam and the next resumes it", () => {
  expect(names()).toEqual(["Pause Claude", "Pause Codex", "Pause Gemini", "Pause Cursor"]);
  expect(count()).toBe("4 connected");

  act(() => document.querySelector("button")?.click());
  expect(names()).toEqual(["Resume Claude", "Pause Codex", "Pause Gemini", "Pause Cursor"]);
  expect(count()).toBe("3 connected");

  act(() => document.querySelector("button")?.click());
  expect(names()).toEqual(["Pause Claude", "Pause Codex", "Pause Gemini", "Pause Cursor"]);
});

test("the beams run only while the scene is on screen", () => {
  const scene = document.querySelector('[role="group"]');
  expect(scene?.hasAttribute("data-running")).toBe(false);

  see(true);
  expect(scene?.hasAttribute("data-running")).toBe(true);

  see(false);
  expect(scene?.hasAttribute("data-running")).toBe(false);
});
