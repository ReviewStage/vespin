// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { FocusCaughtUp, focusReviewWords, focusTallyWords } from "./inbox-focus-caught-up.js";

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

const PRESSED = {
  BACK: "back",
  REVIEW: "review",
  DONE: "done",
} as const;

type Pressed = (typeof PRESSED)[keyof typeof PRESSED];

function mounted(pass: { done: number; skipped: number }) {
  const ran: Pressed[] = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  act(() => {
    root?.render(
      createElement(FocusCaughtUp, {
        pass,
        back: () => ran.push(PRESSED.BACK),
        onReview: () => ran.push(PRESSED.REVIEW),
        onDone: () => ran.push(PRESSED.DONE),
        holdsKeys: () => true,
      }),
    );
  });

  return { ran, frame: host };
}

function buttonNamed(frame: HTMLElement, name: string): HTMLButtonElement | undefined {
  return [...frame.querySelectorAll("button")].find((each) => each.textContent?.trim() === name);
}

test("words the pass's tally and its review", () => {
  expect(focusTallyWords({ done: 2, skipped: 3 })).toBe("2 done · 3 skipped");
  expect(focusTallyWords({ done: 0, skipped: 6 })).toBe("6 skipped");
  expect(focusTallyWords({ done: 4, skipped: 0 })).toBe("4 done");
  expect(focusReviewWords(3)).toBe("Review 3 skipped");
});

test("the end of the pass shows its tally, and Review and Done act", () => {
  const { ran, frame } = mounted({ done: 2, skipped: 3 });

  expect(frame.textContent).toContain("All caught up");
  expect(frame.textContent).toContain("2 done · 3 skipped");

  act(() => buttonNamed(frame, "Review 3 skipped")?.click());
  act(() => buttonNamed(frame, "Done")?.click());

  expect(ran).toEqual([PRESSED.REVIEW, PRESSED.DONE]);
});

test("offers no review when nothing was skipped", () => {
  const { frame } = mounted({ done: 4, skipped: 0 });

  expect(buttonNamed(frame, "Done")).toBeDefined();
  expect(
    [...frame.querySelectorAll("button")].some((each) => each.textContent?.includes("Review")),
  ).toBe(false);
});

test("steps back from the end of the pass to the last card", () => {
  const { ran } = mounted({ done: 0, skipped: 6 });

  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", cancelable: true }));
  });

  expect(ran).toEqual([PRESSED.BACK]);
});
