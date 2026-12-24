// @vitest-environment jsdom

import { MOTION_DELAY_MS } from "@repo/brand";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { IconButton } from "../button/button.js";
import { HoverCard } from "../hover-card/hover-card.js";
import { Tooltip } from "./hint.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const roots: Root[] = [];

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete document.documentElement.dataset.keyboard;

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function mount(element: React.ReactElement): void {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(element));
}

function onlyButton(): HTMLElement {
  const found = document.querySelector<HTMLElement>("button");

  if (found === null) throw new Error("no button drawn");

  return found;
}

function hover(control: HTMLElement): HTMLElement {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  act(() => {
    control.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
  });
  act(() => {
    vi.advanceTimersByTime(MOTION_DELAY_MS.HINT);
  });
  const pill = document.querySelector<HTMLElement>("[role='tooltip']");

  if (pill === null) throw new Error("no tooltip stood");

  return pill;
}

test("a hint of fixed product copy shows its words and shortcut in a replay", () => {
  mount(
    createElement(Tooltip, {
      label: "New task",
      command: APP_COMMAND.NEW_TASK,
      fixedCopy: true,
      children: createElement(IconButton, { icon: null, label: "New task" }),
    }),
  );
  const pill = hover(onlyButton());

  expect(pill.textContent).toContain("New task");
  expect(pill.querySelector(`.${REPLAY_PRIVATE}`)).toBeNull();
  expect(pill.closest(`.${REPLAY_PRIVATE}`)).toBeNull();
});

test("a hint that is not marked fixed copy keeps its words masked in a replay, on its pill and in its spoken words", () => {
  mount(
    createElement(Tooltip, {
      label: "Ada Lovelace's launch plan",
      children: createElement(IconButton, { icon: null, label: "Open" }),
    }),
  );
  const control = onlyButton();
  const pill = hover(control);
  const spoken = document.getElementById(control.getAttribute("aria-describedby") ?? "");

  expect(pill.textContent).toBe("Ada Lovelace's launch plan");
  expect(pill.querySelector(`.${REPLAY_PRIVATE}`)?.textContent).toBe("Ada Lovelace's launch plan");
  expect(spoken?.textContent).toBe("Ada Lovelace's launch plan");
  expect(spoken?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();
});

const TRIGGER = new DOMRect(100, 100, 80, 20);
const CARD = new DOMRect(100, 126, 280, 120);

function pointer(type: string, target: EventTarget, at: readonly [number, number], by = "mouse") {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        clientX: at[0],
        clientY: at[1],
        pointerType: by,
        isPrimary: true,
      }),
    );
  });
}

function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const cardStands = () => document.querySelector("[role='tooltip']") !== null;

function mountCarded(): void {
  mount(
    createElement(Tooltip, {
      label: "Ada Lovelace",
      card: createElement(HoverCard, null, "Ada Lovelace"),
      children: createElement(IconButton, { icon: null, label: "Ada" }),
    }),
  );
}

function openCard(): HTMLElement {
  mountCarded();
  const control = onlyButton();
  vi.spyOn(control, "getBoundingClientRect").mockReturnValue(TRIGGER);
  const card = hover(control);
  vi.spyOn(card, "getBoundingClientRect").mockReturnValue(CARD);

  return control;
}

test("a card stays while the pointer travels to it, and leaves soon after the pointer turns away", () => {
  const control = openCard();

  pointer("pointerout", control, [102, 120]);

  for (const x of [120, 160, 200]) {
    pass(MOTION_DELAY_MS.SETTLE);
    pointer("pointermove", document.body, [x, 125]);
  }

  pass(MOTION_DELAY_MS.SETTLE);
  expect(cardStands()).toBe(true);

  pointer("pointermove", document.body, [200, 60]);
  pass(MOTION_DELAY_MS.SETTLE);
  expect(cardStands()).toBe(false);
});

test("a card leaves when the pointer stops on its way there", () => {
  const control = openCard();

  pointer("pointerout", control, [110, 120]);
  pass(MOTION_DELAY_MS.TRAVEL);

  expect(cardStands()).toBe(false);
});

test("a tap elsewhere takes down a card the pointer opened, and a tap on its control opens none", () => {
  const control = openCard();

  pointer("pointerdown", document.body, [400, 400], "touch");
  expect(cardStands()).toBe(false);

  pointer("pointerover", control, [110, 110], "touch");
  pointer("pointerdown", control, [110, 110], "touch");
  pointer("pointerup", control, [110, 110], "touch");
  act(() => control.click());
  pass(MOTION_DELAY_MS.HINT);
  expect(cardStands()).toBe(false);
});

test("a tap elsewhere ends a rest before its card opens", () => {
  mountCarded();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  pointer("pointerover", onlyButton(), [110, 110]);
  pointer("pointerdown", document.body, [400, 400], "touch");
  pass(MOTION_DELAY_MS.HINT);

  expect(cardStands()).toBe(false);
});

function toolbar(): readonly [HTMLElement, HTMLElement] {
  mount(
    createElement(
      "div",
      null,
      ...["Feedback", "Settings"].map((label) =>
        createElement(Tooltip, {
          key: label,
          label,
          children: createElement(IconButton, { icon: null, label }),
        }),
      ),
    ),
  );
  const [first, second] = document.querySelectorAll<HTMLElement>("button");

  if (first === undefined || second === undefined) throw new Error("no toolbar drawn");

  return [first, second];
}

function pills(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="tooltip"]')];
}

test("keyboard focus shows a control's hint with no wait", () => {
  const [first] = toolbar();
  document.documentElement.dataset.keyboard = "true";
  act(() => first.focus());

  expect(pills().map((pill) => pill.textContent)).toEqual(["Feedback"]);
  expect(pills()[0]?.hasAttribute("data-instant")).toBe(false);
});

test("a pointer moving to a neighbor swaps the hint at once, without either one animating", () => {
  const [first, second] = toolbar();
  expect(hover(first).hasAttribute("data-instant")).toBe(false);

  act(() => {
    first.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: second }));
    second.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, relatedTarget: first }));
  });

  expect(pills().map((pill) => pill.textContent)).toEqual(["Settings"]);
  expect(pills()[0]?.hasAttribute("data-instant")).toBe(true);
});
