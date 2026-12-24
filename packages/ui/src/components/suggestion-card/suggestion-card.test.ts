// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { SuggestionCard } from "./suggestion-card.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

type CardProps = Parameters<typeof SuggestionCard>[0];

function drawn(props: Partial<CardProps> = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const draw = (patch: Partial<CardProps>) =>
    act(() =>
      root.render(
        createElement(SuggestionCard, {
          glyph: null,
          name: "Memory digest",
          detail: "Posts the week's memories.",
          onPress: () => undefined,
          ...patch,
        }),
      ),
    );

  draw(props);

  const button = (label: string): HTMLButtonElement => {
    const found = [...container.querySelectorAll("button")].find(
      (each) => (each.getAttribute("aria-label") ?? each.textContent) === label,
    );

    if (found === undefined) throw new Error(`no button "${label}"`);

    return found;
  };

  return { container, draw, button };
}

test("a card given only its first props is one press with no other control", () => {
  const { container } = drawn();

  expect(container.querySelectorAll("button")).toHaveLength(1);
});

test("the switcher counts the alternatives and goes round at either end, without pressing the card", () => {
  const onStep = vi.fn();
  const onPress = vi.fn();
  const { container, draw, button } = drawn({ onPress, alternatives: { at: 1, total: 3, onStep } });

  expect(container.textContent).toContain("1 of 3");
  act(() => button("Previous suggestion").click());
  draw({ onPress, alternatives: { at: 3, total: 3, onStep } });
  act(() => button("Next suggestion").click());

  expect(onStep.mock.calls).toEqual([[3], [1]]);
  expect(onPress).not.toHaveBeenCalled();
});

test("a need is a button that presses the card, and only words while the card is disabled", () => {
  const onPress = vi.fn();
  const needs = { mark: null, words: "Connect Sentry" };
  const { container, draw, button } = drawn({ onPress, needs });

  act(() => button("Connect Sentry").click());
  expect(onPress).toHaveBeenCalledOnce();

  draw({ onPress, needs, disabled: true });
  expect(container.textContent).toContain("Connect Sentry");
  expect(() => button("Connect Sentry")).toThrow();
});

test("a lone alternative draws no switcher", () => {
  const { container } = drawn({ alternatives: { at: 1, total: 1, onStep: () => undefined } });

  expect(container.querySelectorAll("button")).toHaveLength(1);
});

test("accepting turns the pressed button into Undo, which keeps focus, and the card takes no press", () => {
  const onAccept = vi.fn();
  const onUndo = vi.fn();
  const onDismiss = vi.fn();
  const accept = { label: "Add", onAccept };
  const { container, draw, button } = drawn({ accept, onDismiss });

  button("Add").focus();
  act(() => button("Add").click());
  act(() => button("Dismiss Memory digest").click());
  expect(onAccept).toHaveBeenCalledOnce();
  expect(onDismiss).toHaveBeenCalledOnce();

  draw({ accept, onDismiss, accepted: { words: "Added", onUndo } });
  expect(container.textContent).toContain("Added");
  expect(document.activeElement).toBe(button("Undo"));
  expect(container.querySelector<HTMLButtonElement>("[data-card-press]")?.disabled).toBe(true);
  expect(() => button("Dismiss Memory digest")).toThrow();

  act(() => button("Undo").click());
  expect(onUndo).toHaveBeenCalledOnce();
});
