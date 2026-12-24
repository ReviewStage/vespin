// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import {
  RECOMMENDATION_SIGNAL,
  type Recommendation,
  SmartRecommendation,
} from "./smart-recommendation.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

const DIGEST: Recommendation = {
  id: "digest",
  label: "Memory digest",
  reason: "Posts the week's memories.",
  signal: RECOMMENDATION_SIGNAL.STRONG,
  signalText: "Ready to add",
  acceptText: "Add",
};

const TRIAGE: Recommendation = {
  id: "triage",
  label: "Triage a red main",
  reason: "Finds why a check failed.",
  signal: RECOMMENDATION_SIGNAL.GOOD,
  signalText: "Needs a repository",
  acceptText: "Set up",
};

type Props = Parameters<typeof SmartRecommendation>[0];

function drawn() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const onAccept = vi.fn();
  const onUndo = vi.fn();

  const draw = (patch: Partial<Props> = {}) =>
    act(() =>
      root.render(
        createElement(SmartRecommendation, {
          title: "Suggested automation",
          options: [DIGEST, TRIAGE],
          onAccept,
          onUndo,
          ...patch,
        }),
      ),
    );

  draw();

  const button = (words: string): HTMLButtonElement => {
    const found = [...container.querySelectorAll("button")].find((each) =>
      each.textContent?.startsWith(words),
    );

    if (found === undefined) throw new Error(`no button "${words}"`);

    return found;
  };

  const press = (words: string) => act(() => button(words).click());

  const key = (name: string) =>
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
      );
    });

  return { container, draw, button, press, key, onAccept, onUndo };
}

test("an alternative picked by keyboard takes the card, and focus goes back to Alternatives", () => {
  const { container, button, press, key, onAccept } = drawn();
  press("Alternatives");
  expect(document.activeElement).toBe(button("Memory digest"));

  key("ArrowDown");
  expect(document.activeElement).toBe(button("Triage a red main"));
  act(() => button("Triage a red main").click());

  expect(container.textContent).toContain("Finds why a check failed.");
  expect(container.querySelector('[role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(button("Alternatives"));
  press("Set up");
  expect(onAccept).toHaveBeenCalledExactlyOnceWith(TRIAGE);
});

test("Escape and a press outside close the alternatives without a choice", () => {
  const { container, button, press, key } = drawn();
  press("Alternatives");
  key("Escape");
  expect(container.querySelector('[role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(button("Alternatives"));

  press("Alternatives");
  act(() => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(container.querySelector('[role="menu"]')).toBeNull();
  expect(container.textContent).toContain("Posts the week's memories.");
});

test("the head folds the reason out of reach and back", () => {
  const { button, press, container } = drawn();
  const folded = () => container.querySelector("p")?.closest("[inert]") !== null;
  expect(folded()).toBe(false);

  press("Suggested automation");
  expect(button("Suggested automation").getAttribute("aria-expanded")).toBe("false");
  expect(folded()).toBe(true);

  press("Suggested automation");
  expect(folded()).toBe(false);
});

test("the pressed button is held while accepting, then becomes Undo and keeps focus", () => {
  const { container, draw, button, press, onAccept, onUndo } = drawn();
  button("Add").focus();
  press("Add");
  draw({ accepting: DIGEST.id });
  press("Add");
  expect(onAccept).toHaveBeenCalledOnce();

  draw({ accepting: DIGEST.id, accepted: DIGEST.id });
  expect(container.textContent).toContain("Memory digest added");
  expect(document.activeElement).toBe(button("Undo"));
  expect(() => button("Alternatives")).toThrow();

  press("Undo");
  expect(onUndo).toHaveBeenCalledExactlyOnceWith(DIGEST);
});

test("a disabled option takes no accept, and a lone option offers no alternatives", () => {
  const { draw, press, button, onAccept } = drawn();
  draw({ options: [{ ...DIGEST, disabled: true }] });
  press("Add");
  expect(onAccept).not.toHaveBeenCalled();
  expect(() => button("Alternatives")).toThrow();
});
