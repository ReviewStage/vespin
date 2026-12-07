// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { AgentQueue } from "@repo/features/agent-queue-wire";
import { AGENT_CALL_FAILURE, type AgentQueueAnswerView } from "@repo/features/agent-view";
import { AGENT_STATUS } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import { OWN_TRANSCRIPT } from "@repo/host/app-state";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { fakeActPort, fakeActPortCalls, fakeAppBridge } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { type AgentQueueControl, useAgentQueue } from "./use-agent-queue.js";
import { useAgentTranscript } from "./use-agent-transcript.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const AGENT_ID = "3f6b2c1a-8d4e-4a7b-9c2d-1e5f6a7b8c9d";

const TRANSCRIPT = { kind: "agent", agentId: AGENT_ID } as const;

const QUEUE: AgentQueue = {
  messages: [
    { id: "queued-tests", text: "Run the tests", queuedBy: "user-ada" },
    { id: "queued-docs", text: "Update the docs", queuedBy: "user-ada" },
    { id: "queued-push", text: "Push the branch", queuedBy: "user-ada" },
  ],
  revision: 4,
};

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
});

function mountQueue() {
  const document = stateWith(
    {},
    {
      [LIVE_READ.TRANSCRIPT]: {
        [AGENT_ID]: {
          [OWN_TRANSCRIPT]: {
            rows: {
              messages: [],
              pages: 1,
              word: { status: AGENT_STATUS.RUNNING, title: null, caughtUp: true, queue: QUEUE },
            },
          },
        },
      },
    },
  );

  fakeAppBridge({
    requestAppState: () => Promise.resolve(structuredClone(document)),
    onAppState: () => () => undefined,
  });
  let control: AgentQueueControl | undefined;

  function Queue() {
    const transcript = useAgentTranscript({ transcript: TRANSCRIPT, shown: false });
    control = useAgentQueue(AGENT_ID, transcript.queue);

    return createElement(
      "ol",
      null,
      control.messages.map((message) => createElement("li", { key: message.id }, message.text)),
    );
  }

  const list = window.document.createElement("div");
  root = createRoot(list);
  act(() => root?.render(withQueryClient(createElement(Queue))));

  return {
    list,
    control: () => {
      assert.ok(control);

      return control;
    },
  };
}

function textsIn(list: HTMLElement): readonly string[] {
  return [...list.querySelectorAll("li")].map((row) => row.textContent ?? "");
}

test("a message moved in an agent's queue stands at its new place before main hands the order back, and goes back where it stood when the move is refused", async () => {
  const { list, control } = mountQueue();
  await vi.waitFor(() => assert.equal(textsIn(list).length, 3));
  const { promise: answered, resolve: answer } = Promise.withResolvers<AgentQueueAnswerView>();
  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.AGENTS_QUEUE]: () => answered });

  act(() => control().move(0, 2));

  await vi.waitFor(() =>
    assert.deepEqual(textsIn(list), ["Update the docs", "Push the branch", "Run the tests"]),
  );
  answer({ failure: AGENT_CALL_FAILURE.UNANSWERED });

  await vi.waitFor(() =>
    assert.deepEqual(textsIn(list), ["Run the tests", "Update the docs", "Push the branch"]),
  );
});
