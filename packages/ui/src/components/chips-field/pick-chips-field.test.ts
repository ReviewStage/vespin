// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type FieldChip, PickChipsField } from "../../index.js";

class StandInResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", StandInResizeObserver);
  Element.prototype.scrollIntoView ??= () => undefined;
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const PEOPLE = [
  { id: "ada", label: "Ada Reyes" },
  { id: "grace", label: "Grace Lund" },
];

test("focus alone keeps the list shut, typing and Enter add a chip, Backspace twice takes it off, a fixed chip stays, and leaving drops what was typed", () => {
  function Harness(): React.JSX.Element {
    const [chips, setChips] = useState<readonly FieldChip[]>([
      { id: "you", words: "You", mark: null, fixed: true },
    ]);

    return createElement(PickChipsField, {
      label: "Add people",
      noMatch: "No match",
      chips,
      rows: PEOPLE.filter(({ id }) => !chips.some((chip) => chip.id === id)),
      onPick: (id) =>
        setChips([
          ...chips,
          ...PEOPLE.flatMap((each) =>
            each.id === id ? [{ id, words: each.label, mark: null }] : [],
          ),
        ]),
      onRemove: (id) => setChips(chips.filter((chip) => chip.id !== id)),
    });
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(createElement(Harness)));
  const field = document.querySelector("input");

  if (field === null) throw new Error("the field was not drawn");
  const options = () => [...document.querySelectorAll('[role="option"]')];
  const chips = () => [...document.querySelectorAll(".ui-tag__chip")].map((c) => c.textContent);

  const type = (words: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, words);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });

  const press = (key: string) =>
    act(() => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });

  act(() => field.focus());
  expect(options()).toHaveLength(0);

  type("gra");
  expect(options().map((option) => option.textContent)).toEqual(["Grace Lund"]);
  press("Enter");
  expect(chips()).toEqual(["You", "Grace Lund"]);
  expect(field.value).toBe("");

  press("Backspace");
  expect(chips()).toEqual(["You", "Grace Lund"]);
  press("Backspace");
  expect(chips()).toEqual(["You"]);
  press("Backspace");
  press("Backspace");
  expect(chips()).toEqual(["You"]);

  type("ada");
  act(() => field.blur());
  expect(field.value).toBe("");
  expect(chips()).toEqual(["You"]);
  act(() => root.unmount());
});
