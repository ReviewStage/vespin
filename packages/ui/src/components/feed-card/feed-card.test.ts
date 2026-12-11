// @vitest-environment jsdom

import { TASK_STATUS } from "@repo/features/task-wire";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { FeedCard } from "./feed-card.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SETTLED = "Answered";
const THREAD = "Cut the release tonight.";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function HandledCard(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(0);

  return createElement(
    "div",
    null,
    createElement(FeedCard, {
      place: "Release manager",
      onOpenPlace: () => setOpened((count) => count + 1),
      standing: { status: TASK_STATUS.DONE, label: SETTLED, settled: SETTLED },
      fold: { open, onToggle: () => setOpen((was) => !was) },
      children: THREAD,
    }),
    createElement("output", null, `place opened ${opened}`),
  );
}

function draw(): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(HandledCard)));

  return container;
}

function press(target: Element | null | undefined): void {
  if (!(target instanceof HTMLElement)) throw new Error("Nothing to press");
  act(() => target.click());
}

function byText(within: HTMLElement, words: string): HTMLElement | undefined {
  return [...within.querySelectorAll<HTMLElement>("*")].find(
    (each) => each.children.length === 0 && each.textContent === words,
  );
}

test("a press on a folded card's head toggles its fold, and the place in it keeps its own press", () => {
  const card = draw();

  press(byText(card, SETTLED));
  expect(card.textContent).toContain(THREAD);

  press(byText(card, SETTLED));
  expect(card.textContent).not.toContain(THREAD);

  press(byText(card, "Release manager")?.closest("button"));
  expect(card.textContent).not.toContain(THREAD);
  expect(card.textContent).toContain("place opened 1");
});

test("a press on a pressable card's bare ground runs onPress without catching nested controls", () => {
  let pressed = 0;
  let openedPlace = 0;
  let nested = 0;

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(FeedCard, {
        place: "Release manager",
        title: "Reply",
        onOpenPlace: () => {
          openedPlace += 1;
        },
        onPress: () => {
          pressed += 1;
        },
        children: createElement(
          "div",
          null,
          createElement("span", null, "Make a new agent"),
          createElement(
            "button",
            {
              type: "button",
              onClick: () => {
                nested += 1;
              },
            },
            "Send",
          ),
        ),
      }),
    ),
  );

  press(byText(container, "Make a new agent"));
  expect(pressed).toBe(1);

  press(byText(container, "Reply"));
  expect(pressed).toBe(2);

  press(byText(container, "Release manager")?.closest("button"));
  expect(openedPlace).toBe(1);
  expect(pressed).toBe(2);

  press(byText(container, "Send"));
  expect(nested).toBe(1);
  expect(pressed).toBe(2);
});

test("a press inside a contenteditable textbox or radio control does not trigger FeedCard onPress", () => {
  let pressed = 0;

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      createElement(FeedCard, {
        place: "Release manager",
        onPress: () => {
          pressed += 1;
        },
        children: createElement(
          "div",
          null,
          createElement(
            "div",
            { contentEditable: true, suppressContentEditableWarning: true, role: "textbox" },
            "Version value",
          ),
          createElement("div", { role: "radio", "aria-checked": false }, "Option A"),
        ),
      }),
    ),
  );

  press(byText(container, "Version value"));
  press(byText(container, "Option A"));
  expect(pressed).toBe(0);
});
