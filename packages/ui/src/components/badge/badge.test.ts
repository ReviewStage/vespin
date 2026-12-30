// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { Badge, type BadgeProps } from "./badge.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function wordsOf(props: BadgeProps): string | null {
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(createElement(Badge, props)));
  const words = host.childElementCount === 0 ? null : host.textContent;
  act(() => root.unmount());

  return words;
}

test("a count is capped at its max, never drops below zero, and draws nothing when it is no number", () => {
  expect(wordsOf({ count: 7 })).toBe("7");
  expect(wordsOf({ count: 128 })).toBe("99+");
  expect(wordsOf({ count: 12, max: 9 })).toBe("9+");
  expect(wordsOf({ count: -3 })).toBe("0");
  expect(wordsOf({ count: Number.NaN })).toBeNull();
});
