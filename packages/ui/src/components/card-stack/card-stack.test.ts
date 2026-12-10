// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { CARD_FLING, CardStack } from "./card-stack.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function drawStack(steps: string[]): HTMLTextAreaElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  const stay = () => undefined;

  act(() =>
    root.render(
      createElement(CardStack, {
        label: "Inbox cards",
        cardKey: "first",
        place: { at: 2, total: 3, settled: 0, whole: 3 },
        previous: { label: "Previous card", onStep: () => steps.push("previous") },
        next: { label: "Next card", onStep: () => steps.push("next") },
        acts: [],
        flings: {
          [CARD_FLING.BACK]: { label: "Skip", onFling: stay },
          [CARD_FLING.ON]: { label: "Done", onFling: stay },
        },
        holdsKeys: () => true,
        children: createElement("textarea", { "aria-label": "Reply" }),
      }),
    ),
  );

  const reply = host.querySelector("textarea");

  if (reply === null) throw new Error("the card's reply box was not drawn");

  return reply;
}

function press(target: EventTarget, key: string): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

test("arrows and Escape step through the stack, but not while typing in the card", () => {
  const steps: string[] = [];
  const reply = drawStack(steps);

  press(document.body, "ArrowRight");
  press(document.body, "ArrowLeft");
  press(document.body, "Escape");
  press(reply, "ArrowLeft");
  press(reply, "Escape");

  expect(steps).toEqual(["next", "previous", "next"]);
});
