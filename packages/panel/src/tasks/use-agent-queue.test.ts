// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { AgentQueue, QueuedMessage } from "@repo/features/agent-queue-wire";
import { AGENT_CALL_FAILURE, type AgentQueueAnswerView } from "@repo/features/agent-view";
import { AGENT_STATUS, type AgentQueueChange, QUEUE_CHANGE } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import { OWN_TRANSCRIPT } from "@repo/host/app-state";
import { mp4Bytes } from "@repo/wire/testing";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { fakeActPort, fakeActPortCalls, fakeAppBridge } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { ToastHost } from "../toast-host.js";
import type { BoxHeld } from "./refused-send.js";
import {
  type AgentQueueControl,
  type QueueEditing,
  useAgentQueue,
  useQueueEditing,
} from "./use-agent-queue.js";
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

test("Edit on a queued message whose video is too large to send inline holds it as an upload, which Save sends, and one that cannot be uploaded is named", async () => {
  const video = new Uint8Array(4_000_000);
  video.set(mp4Bytes(4, 3));
  const base64 = Buffer.from(video).toString("base64");
  const changes: AgentQueueChange[] = [];
  let uploads = 0;

  fakeAppBridge({});
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_ATTACHMENT_UPLOAD]: () => {
      uploads += 1;

      return Promise.resolve(
        uploads === 1
          ? { upload: "signed-again", url: "https://blob.test/put", headers: {} }
          : { failure: AGENT_CALL_FAILURE.UNANSWERED },
      );
    },
  });
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));

  let held: BoxHeld = { text: "", attachments: [] };

  let editing: QueueEditing | undefined;

  const queued: QueuedMessage = {
    id: "queued-video",
    text: "Watch this",
    queuedBy: "user-ada",
    files: [{ name: "Screen Recording.mov", mediaType: "video/mp4", id: "kept-video" }],
  };

  function Editing() {
    editing = useQueueEditing(
      {
        heldNow: () => held,
        sentHeld: () => undefined,
        updateHeld: (next) => {
          held = next(held) ?? held;
        },
      },
      {
        listed: new Set([queued.id]),
        change: (change) => {
          changes.push(change);

          return Promise.resolve({ queue: QUEUE });
        },
      },
      {
        owner: AGENT_ID,
        shownBy: AGENT_ID,
        read: () => Promise.resolve({ contentType: "video/mp4", base64 }),
      },
    );

    return null;
  }

  const host = window.document.createElement("div");
  window.document.body.append(host);
  root = createRoot(host);
  act(() =>
    root?.render(
      withQueryClient(createElement("div", null, createElement(Editing), createElement(ToastHost))),
    ),
  );

  await act(async () => editing?.edit(queued));
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await new Promise((done) => setTimeout(done, 0));
  });

  const upload = {
    name: "Screen Recording.mov",
    mediaType: "video/mp4",
    upload: "signed-again",
    byteCount: video.byteLength,
  };

  assert.deepEqual(held, { text: "Watch this", attachments: [upload] });
  await act(async () => editing?.save());
  assert.deepEqual(changes.at(-1), {
    change: QUEUE_CHANGE.EDIT,
    messageId: queued.id,
    text: "Watch this",
    attachments: [upload],
  });

  held = { text: "", attachments: [] };
  await act(async () => editing?.edit({ ...queued, id: "queued-video-again" }));
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await new Promise((done) => setTimeout(done, 0));
  });
  assert.ok(
    window.document.body.textContent?.includes("Screen Recording.mov couldn't be uploaded."),
    window.document.body.textContent ?? "",
  );
  assert.deepEqual(held, { text: "", attachments: [] }, "the box is given back as it stood");
});
