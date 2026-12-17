// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import {
  FocusCaughtUp,
  FocusZero,
  focusReviewWords,
  focusTallyWords,
} from "./inbox-focus-caught-up.js";

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  vi.useRealTimers();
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

function drag(target: Element, dx: number): void {
  const pointer = { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, button: 0 };

  const at = (type: string, x: number) =>
    new PointerEvent(type, { ...pointer, pointerType: "touch", clientX: x, clientY: 100 });

  act(() => {
    target.dispatchEvent(at("pointerdown", 200));
    window.dispatchEvent(at("pointermove", 200 + dx / 2));
    window.dispatchEvent(at("pointermove", 200 + dx));
    window.dispatchEvent(at("pointerup", 200 + dx));
  });
}

test("dragging the card either way does nothing; only its buttons act", () => {
  vi.useFakeTimers();
  const { ran, frame } = mounted({ done: 2, skipped: 3 });

  const card = [...frame.querySelectorAll("*")].findLast(
    (each) => each.textContent === "All caught up",
  );

  if (card === undefined) throw new Error("the All caught up card was not drawn");

  drag(card, 400);
  drag(card, -400);
  act(() => vi.runAllTimers());

  expect(ran).toEqual([]);
});

function zeroMounted(hadCards: boolean): HTMLDivElement {
  const frame = document.createElement("div");
  host = frame;
  document.body.append(frame);
  root = createRoot(frame);

  act(() => {
    root?.render(createElement(FocusZero, { hadCards, toFeed: undefined }));
  });

  return frame;
}

test("a member who never had a card is told nothing waits on them, not Inbox zero", () => {
  const frame = zeroMounted(false);

  expect(frame.textContent).toContain("Nothing is waiting on you.");
  expect(frame.textContent).not.toContain("Inbox zero");
});
