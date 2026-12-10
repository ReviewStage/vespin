// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test } from "vitest";
import { ComposerStandIn } from "./composer-stand-in.js";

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

test("a stand-in refuses what is typed into it and tells the text typed so far, a key taken back and a composition included", () => {
  const told: string[] = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root?.render(
      createElement(ComposerStandIn, {
        label: "Reply",
        placeholder: "Reply to the agent",
        onOpen: () => undefined,
        typing: { onTyped: (text) => told.push(text), onComposing: () => undefined },
      }),
    ),
  );
  const field = document.querySelector<HTMLElement>('[role="textbox"]');
  assert.ok(field, "the stand-in draws a textbox");

  const kept = ["h", "e", "l", "o"].map((key) => field.dispatchEvent(input("insertText", key)));
  field.dispatchEvent(input("deleteContentBackward", null));
  field.dispatchEvent(input("insertText", "p"));
  field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  field.append("日本");
  field.dispatchEvent(new CompositionEvent("compositionend", { data: "日本", bubbles: true }));

  assert.deepEqual(kept, [false, false, false, false]);
  assert.equal(told.at(-1), "help日本");
  assert.equal(field.textContent, "");
});
