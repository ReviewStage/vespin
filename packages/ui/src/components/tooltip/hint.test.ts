// @vitest-environment jsdom

import { MOTION_DELAY_MS } from "@repo/brand";
import { act, createElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { mount } from "../../testing/mount.js";
import { Button, IconButton } from "../button/button.js";
import { Tooltip } from "./hint.js";

afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.keyboard;
});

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
      keys: { glyphs: ["⌘", "N"], worded: false, aria: "Meta+N", matches: () => false },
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

test("moving the pointer onto a tooltip pill keeps it open and sets dir=auto on its label", () => {
  mount(
    createElement(Tooltip, {
      label: "New task",
      children: createElement(IconButton, { icon: null, label: "Open" }),
    }),
  );
  const control = onlyButton();
  const pill = hover(control);

  expect(pill.classList.contains("pointer-events-none")).toBe(false);
  expect(pill.querySelector("span[dir='auto']")?.textContent).toBe("New task");

  act(() => {
    control.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: pill }));
    pill.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, relatedTarget: control }));
  });
  act(() => {
    vi.advanceTimersByTime(MOTION_DELAY_MS.SETTLE * 2);
  });

  expect(pills().map((each) => each.textContent)).toEqual(["New task"]);

  act(() => {
    pill.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: null }));
  });
  act(() => {
    vi.advanceTimersByTime(MOTION_DELAY_MS.SETTLE);
  });

  expect(pills()).toEqual([]);
});

test("Escape closes an open tooltip marked handled for the page, and still reaches the dialog around it", () => {
  mount(
    createElement(Tooltip, {
      label: "New task",
      children: createElement(IconButton, { icon: null, label: "Open" }),
    }),
  );
  const control = onlyButton();
  hover(control);

  const outerEscapes: KeyboardEvent[] = [];
  const onOuter = (event: KeyboardEvent) => outerEscapes.push(event);
  document.addEventListener("keydown", onOuter);

  const escapeKey = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });

  act(() => {
    control.dispatchEvent(escapeKey);
  });

  document.removeEventListener("keydown", onOuter);

  expect(escapeKey.defaultPrevented).toBe(true);
  expect(outerEscapes).toEqual([escapeKey]);
  expect(pills()).toEqual([]);
});

test.each([false, true])(
  "holding a button shows its hint and letting go does not press it, disabled: %s",
  (disabled) => {
    vi.useFakeTimers();
    mount(
      createElement(Tooltip, {
        label: "Every Monday",
        children: createElement(Button, {
          children: "Memory digest",
          disabled,
          focusableWhenDisabled: true,
          onClick: () => undefined,
        }),
      }),
    );
    const control = onlyButton();

    act(() => {
      control.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", isPrimary: true }),
      );
    });
    act(() => vi.advanceTimersByTime(500));

    expect(pills()).toHaveLength(1);

    const release = new Event("touchend", { bubbles: true, cancelable: true });
    act(() => {
      control.dispatchEvent(release);
    });

    expect(release.defaultPrevented).toBe(true);
  },
);
