// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { CardStack } from "./card-stack.js";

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

  act(() =>
    root.render(
      createElement(CardStack, {
        label: "Inbox cards",
        cardKey: "first",
        place: { at: 2, total: 3 },
        previous: { label: "Previous card", onStep: () => steps.push("previous") },
        next: { label: "Next card", onStep: () => steps.push("next") },
        acts: [],
        holdsKeys: () => true,
        children: [
          createElement("textarea", { key: "reply", "aria-label": "Reply" }),
          createElement("input", { key: "option", type: "radio", "aria-label": "Option" }),
        ],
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

test("Escape on a picked option steps on, and its arrows stay with the options", () => {
  const steps: string[] = [];
  drawStack(steps);
  const option = document.querySelector("input");

  if (option === null) throw new Error("the card's option was not drawn");

  press(option, "ArrowRight");
  press(option, "Escape");

  expect(steps).toEqual(["next"]);
});
