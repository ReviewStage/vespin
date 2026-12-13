// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { CARD_FLING, CardStack } from "./card-stack.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  vi.useRealTimers();

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function drawStack(steps: string[]): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      createElement(CardStack, {
        label: "Inbox cards",
        cardKey: "first",
        place: { at: 2, total: 3, settled: 0, whole: 3 },
        previous: { label: "Previous card", onStep: () => steps.push("previous") },
        next: { label: "Next card", onStep: () => steps.push("next") },
        acts: [
          { label: "Skip", fling: CARD_FLING.BACK, onAct: () => steps.push("skip") },
          { label: "Done", primary: true, fling: CARD_FLING.ON, onAct: () => steps.push("done") },
        ],
        holdsKeys: () => true,
        children: createElement("textarea", { "aria-label": "Reply" }),
      }),
    ),
  );

  return host;
}

function replyIn(host: HTMLElement): HTMLTextAreaElement {
  const reply = host.querySelector("textarea");

  if (reply === null) throw new Error("the card's reply box was not drawn");

  return reply;
}

function actIn(host: HTMLElement, label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((each) => each.textContent === label);

  if (found === undefined) throw new Error(`the ${label} act was not drawn`);

  return found;
}

function swipe(target: Element, by: number): void {
  const at = { pointerId: 1, isPrimary: true, button: 0, pointerType: "touch", bubbles: true };

  act(() => {
    target.dispatchEvent(new PointerEvent("pointerdown", { ...at, clientX: 200, clientY: 100 }));

    for (const step of [1, 2, 3, 4, 5]) {
      target.dispatchEvent(
        new PointerEvent("pointermove", { ...at, clientX: 200 + (by * step) / 5, clientY: 100 }),
      );
    }

    target.dispatchEvent(new PointerEvent("pointerup", { ...at, clientX: 200 + by, clientY: 100 }));
  });
}

function press(target: EventTarget, key: string): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

test("arrows and Escape step through the stack, but not while typing in the card", () => {
  const steps: string[] = [];
  const reply = replyIn(drawStack(steps));

  press(document.body, "ArrowRight");
  press(document.body, "ArrowLeft");
  press(document.body, "Escape");
  press(reply, "ArrowLeft");
  press(reply, "Escape");

  expect(steps).toEqual(["next", "previous", "next"]);
});

test("swiping the card either way neither skips nor finishes it, while its acts still do", () => {
  vi.useFakeTimers();
  const steps: string[] = [];
  const host = drawStack(steps);
  const card = replyIn(host).parentElement;

  if (card === null) throw new Error("the card was not drawn");

  swipe(card, 600);
  swipe(card, -600);
  act(() => vi.runAllTimers());

  expect(steps).toEqual([]);

  act(() => actIn(host, "Skip").click());
  act(() => vi.runAllTimers());
  act(() => actIn(host, "Done").click());
  act(() => vi.runAllTimers());

  expect(steps).toEqual(["skip", "done"]);
});
