// @vitest-environment jsdom

import assert from "node:assert/strict";
import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { MessageRevealProvider, transcriptLineOf, useMessageReveal } from "./message-links.js";

const MANAGER = "agent-manager";

const MESSAGE = "message-7";

const CLIENT = "client-7";

let root: Root | undefined;

let gone = 0;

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
    rowOf: (messageId) => transcriptLineOf([{ id: MESSAGE, clientId: CLIENT }], messageId)?.id,
    drawn: (messageId) => messageId === MESSAGE,
    gone: () => {
      gone += 1;
    },
  });

  return createElement("div", { "data-message-id": MESSAGE });
}

test("a message link waits for its kept chat to be shown before it reveals the message, named by its line's id or its client id", () => {
  const revealed: number[] = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (shown: boolean, messageId = MESSAGE, ask = 1) =>
    act(() =>
      root?.render(
        createElement(
          MessageRevealProvider,
          {
            value: {
              reveal: { agentId: MANAGER, messageId, ask },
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

  draw(true, CLIENT, 2);
  assert.deepEqual(revealed, [1, 2]);
  assert.equal(gone, 0);
});
