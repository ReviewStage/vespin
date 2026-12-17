// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { ComposerFoot } from "./composer-foot.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

const REASON = "Claude Opus cannot run until you connect a Claude plan or an Anthropic API key.";

function described(element: Element): string {
  return (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

test("a held Send with a reason says why it is off and answers a press with its refusal", () => {
  const refused: string[] = [];
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  act(() =>
    root.render(
      createElement(ComposerFoot, {
        send: {
          label: "Send",
          empty: false,
          held: true,
          refuses: { onRefused: () => refused.push("refused"), words: undefined, reason: REASON },
        },
      }),
    ),
  );

  const send = document.querySelector<HTMLButtonElement>("button[type='submit']");

  expect(send).not.toBeNull();
  expect(send?.hasAttribute("disabled")).toBe(false);
  expect(described(send ?? document.body)).toContain(REASON);

  act(() => send?.click());

  expect(refused).toEqual(["refused"]);
});
