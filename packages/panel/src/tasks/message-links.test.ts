// @vitest-environment jsdom

import assert from "node:assert/strict";
import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { MessageRevealProvider, useMessageReveal } from "./message-links.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const MANAGER = "agent-manager";

const MESSAGE = "message-7";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function Chat() {
  useMessageReveal({
    agentId: MANAGER,
    shown: true,
    caughtUp: true,
    whole: true,
    olderFailed: false,
    loadOlder: () => undefined,
    pages: 1,
    settled: true,
    drawn: (messageId) => messageId === MESSAGE,
    gone: () => undefined,
  });

  return createElement("div", { "data-message-id": MESSAGE });
}

test("a message link waits for its kept chat to be shown before it reveals the message", () => {
  const revealed: number[] = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (shown: boolean) =>
    act(() =>
      root?.render(
        createElement(
          MessageRevealProvider,
          {
            value: {
              reveal: { agentId: MANAGER, messageId: MESSAGE, ask: 1 },
              onRevealed: (ask) => revealed.push(ask),
            },
          },
          createElement(KeptPane, { shown, children: createElement(Chat) }),
        ),
      ),
    );

  draw(false);
  assert.deepEqual(revealed, []);

  draw(true);
  assert.deepEqual(revealed, [1]);
});
