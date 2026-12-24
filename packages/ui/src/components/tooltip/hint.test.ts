// @vitest-environment jsdom

import { MOTION_DELAY_MS } from "@repo/brand";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { act, createElement, Fragment } from "react";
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
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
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

const TRIGGER = new DOMRect(100, 100, 80, 20);
const CARD = new DOMRect(100, 128, 288, 120);

function pointer(
  type: string,
  target: EventTarget,
  at: readonly [number, number],
  by = "mouse",
  relatedTarget?: EventTarget,
) {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: at[0],
        clientY: at[1],
        pointerType: by,
        isPrimary: true,
        relatedTarget: relatedTarget ?? null,
      }),
    );
  });
}

function pass(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const cards = () =>
  pills().map((card) => card.querySelector("[data-named]")?.getAttribute("data-named"));

function carded(name: string, inside?: React.ReactNode): React.ReactElement {
  return createElement(Tooltip, {
    key: name,
    label: name,
    card: createElement(HoverCard, {
      "data-named": name,
      children: createElement(Fragment, null, `${name}'s card`, inside),
    }),
    children: createElement(IconButton, { icon: null, label: name }),
  });
}

function control(name: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`button[aria-label="${name}"]`);

  if (found === null) throw new Error(`no ${name} drawn`);

  return found;
}

function openCard(name: string): readonly [HTMLElement, HTMLElement] {
  const trigger = control(name);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  pointer("pointerover", trigger, [110, 110]);
  pass(MOTION_DELAY_MS.CARD_OPEN);
  const card = pills().at(-1);

  if (card === undefined) throw new Error("no card stood");
  vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(TRIGGER);
  vi.spyOn(card, "getBoundingClientRect").mockReturnValue(CARD);

  return [trigger, card];
}

test("a card stays while the pointer travels to it, however slowly, and leaves soon after the pointer turns away", () => {
  mount(carded("Ada"));
  const [trigger] = openCard("Ada");

  pointer("pointerout", trigger, [102, 120]);

  for (const x of [105, 110, 115]) {
    pass(MOTION_DELAY_MS.CARD_CLOSE);
    pointer("pointermove", document.body, [x, 125]);
  }

  pass(MOTION_DELAY_MS.CARD_CLOSE);
  expect(cards()).toEqual(["Ada"]);

  pointer("pointermove", document.body, [200, 60]);
  expect(cards()).toEqual(["Ada"]);
  pass(MOTION_DELAY_MS.CARD_CLOSE);
  expect(cards()).toEqual([]);
});

test("touch never opens a card, and a press elsewhere closes one at once", () => {
  mount(carded("Ada"));
  const [trigger] = openCard("Ada");

  pointer("pointerdown", document.body, [400, 400], "touch");
  expect(cards()).toEqual([]);

  pointer("pointerout", trigger, [110, 90], "touch");
  pointer("pointerover", trigger, [110, 110], "touch");
  pointer("pointerdown", trigger, [110, 110], "touch");
  pass(MOTION_DELAY_MS.LATE);
  pointer("pointerup", trigger, [110, 110], "touch");
  act(() => trigger.click());
  pass(MOTION_DELAY_MS.CARD_OPEN);
  expect(pills()).toEqual([]);
});

test("a press on the control closes its card, which stays closed until the pointer comes back", () => {
  mount(carded("Ada"));
  const [trigger] = openCard("Ada");

  pointer("pointerdown", trigger, [110, 110]);
  expect(cards()).toEqual([]);
  pointer("pointerover", trigger, [111, 110]);
  pass(MOTION_DELAY_MS.CARD_OPEN);
  expect(cards()).toEqual([]);

  pointer("pointerout", trigger, [110, 90]);
  pointer("pointerover", trigger, [110, 110]);
  pass(MOTION_DELAY_MS.CARD_OPEN);
  expect(cards()).toEqual(["Ada"]);
});

test("opening one card closes another, while a card hung from inside a card leaves it standing", () => {
  mount(createElement("div", null, carded("Ada", carded("Task")), carded("Grace")));
  openCard("Ada");
  openCard("Task");
  expect(cards()).toEqual(["Ada", "Task"]);

  const nested = pills().at(-1);

  if (nested === undefined) throw new Error("no nested card");
  pointer("pointerdown", nested, [120, 140]);
  expect(cards()).toEqual(["Ada", "Task"]);

  pointer("pointerover", control("Grace"), [300, 110]);
  pass(MOTION_DELAY_MS.CARD_OPEN);
  expect(cards()).toEqual(["Grace"]);
});

test("keyboard focus opens a card after the same wait, and Escape closes only the card", () => {
  mount(carded("Ada"));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  document.documentElement.dataset.keyboard = "true";
  act(() => control("Ada").focus());
  expect(cards()).toEqual([]);
  pass(MOTION_DELAY_MS.CARD_OPEN);
  expect(cards()).toEqual(["Ada"]);

  const heard = vi.fn();
  document.body.addEventListener("keydown", heard);
  act(() => {
    control("Ada").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  document.body.removeEventListener("keydown", heard);
  expect(cards()).toEqual([]);
  expect(heard).not.toHaveBeenCalled();
});

test("a choice pressed on a card closes it", () => {
  mount(carded("Ada", createElement("button", { type: "button", "aria-label": "Open" })));
  openCard("Ada");

  act(() => control("Open").click());
  expect(cards()).toEqual([]);
});

test("a control its row hides under the pointer opens no card", () => {
  mount(carded("Ada"));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  pointer("pointerover", control("Ada"), [110, 110]);
  control("Ada").style.visibility = "hidden";
  pass(MOTION_DELAY_MS.CARD_OPEN);

  expect(cards()).toEqual([]);
});
