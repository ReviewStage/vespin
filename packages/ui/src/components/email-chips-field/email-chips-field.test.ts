// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { EMAIL_CHIP_STATE, type EmailChip, EmailChipsField } from "./email-chips-field.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function renderField(initialDraft: string, added: string[]) {
  function Harness(): React.JSX.Element {
    const [chips, setChips] = useState<EmailChip[]>([]);
    const [typed, setTyped] = useState(initialDraft);

    return createElement(EmailChipsField, {
      chips,
      typed,
      onTyped: setTyped,
      onAdd: (value) => {
        added.push(value);
        setChips((current) => [
          ...current,
          {
            id: String(current.length + 1),
            words: value,
            typed: value,
            state: EMAIL_CHIP_STATE.DRAFT,
          },
        ]);

        return [];
      },
      onRemove: (id) => setChips((current) => current.filter((chip) => chip.id !== id)),
      label: "Invitees",
      placeholder: "name@example.com",
    });
  }

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(createElement(Harness)));

  const input = container.querySelector<HTMLInputElement>("input");

  if (input === null) throw new Error("no input");

  return { container, input };
}

test("Tab commits non-blank text without preventing default focus movement or double-committing on blur", () => {
  const added: string[] = [];
  const { input } = renderField("ada@example.com", added);

  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  act(() => {
    input.dispatchEvent(tab);
  });
  act(() => {
    input.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
  });

  expect(tab.defaultPrevented).toBe(false);
  expect(added).toEqual(["ada@example.com"]);
  expect(input.value).toBe("");
});

test("Tab on blank input does not commit or prevent default", () => {
  const added: string[] = [];
  const { input } = renderField("   ", added);

  const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  act(() => {
    input.dispatchEvent(tab);
  });

  expect(tab.defaultPrevented).toBe(false);
  expect(added).toEqual([]);
});
