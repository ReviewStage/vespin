// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test } from "vitest";
import { UnopenedComposerField } from "./composer-field.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
});

function input(inputType: string, data: string | null): InputEvent {
  return new InputEvent("beforeinput", { inputType, data, bubbles: true, cancelable: true });
}

test("a stand-in keeps nothing typed or composed into it", () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root?.render(
      createElement(UnopenedComposerField, {
        label: "Reply",
        placeholder: "Reply to the agent",
        onOpen: () => undefined,
      }),
    ),
  );
  const field = document.querySelector<HTMLElement>('[role="textbox"]');
  assert.ok(field, "the stand-in draws a textbox");

  const typed = field.dispatchEvent(input("insertText", "h"));
  field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  field.append("日本");
  field.dispatchEvent(new CompositionEvent("compositionend", { data: "日本", bubbles: true }));

  assert.equal(typed, false, "the key is refused");
  assert.equal(field.textContent, "", "the composed words are let go");
});
