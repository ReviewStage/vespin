// @vitest-environment jsdom

import assert from "node:assert/strict";
import { READ_MARK, type ReadMark } from "@repo/features/read-mark";
import { ACT_KIND } from "@repo/host/acts";
import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { useManagerChatLooks, useManagerThreadLooks } from "./manager-chat-looks.js";

const MANAGER = "agent-manager";

let root: Root | undefined;

function ChatLooks({ saidAt }: { readonly saidAt: number }) {
  useManagerChatLooks(MANAGER, { saidAt, readThrough: 1 });

  return null;
}

function ThreadLooks({ saidAt }: { readonly saidAt: number }) {
  useManagerThreadLooks({
    agentId: MANAGER,
    root: "message-root",
    readerId: undefined,
    shown: true,
    newestAt: saidAt,
  });

  return null;
}

const LOOKS = { chat: ChatLooks, thread: ThreadLooks } as const;

async function draw(looks: keyof typeof LOOKS, shown: boolean, saidAt: number): Promise<void> {
  act(() =>
    root?.render(
      withQueryClient(
        createElement(KeptPane, { shown, children: createElement(LOOKS[looks], { saidAt }) }),
      ),
    ),
  );
  await settleQueries();
}

function recordedMarks(): ReadMark[] {
  const marks: ReadMark[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.AGENTS_MARK_READ) marks.push(request.payload.readMark);

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: {} });
    },
  });

  root = createRoot(document.body.appendChild(document.createElement("div")));

  return marks;
}

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
});

test("a kept chat marks nothing while hidden and opens again when shown", async () => {
  const marks = recordedMarks();
  await draw("chat", true, 2);
  await draw("chat", true, 3);
  assert.deepEqual(marks, [READ_MARK.READ, READ_MARK.SEEN]);

  await draw("chat", false, 3);
  await draw("chat", false, 4);
  await draw("chat", false, 5);
  assert.deepEqual(marks, [READ_MARK.READ, READ_MARK.SEEN, READ_MARK.SEEN]);

  await draw("chat", true, 5);
  assert.deepEqual(marks, [READ_MARK.READ, READ_MARK.SEEN, READ_MARK.SEEN, READ_MARK.READ]);
});

test("a kept chat's open thread marks nothing while hidden and opens again when shown", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const marks = recordedMarks();
  await draw("thread", true, 2);
  await draw("thread", true, 3);
  assert.deepEqual(marks, [READ_MARK.READ, READ_MARK.SEEN]);

  await draw("thread", false, 4);
  await draw("thread", false, 5);
  assert.deepEqual(marks, [READ_MARK.READ, READ_MARK.SEEN]);

  await draw("thread", true, 5);
  assert.deepEqual(marks, [READ_MARK.READ, READ_MARK.SEEN, READ_MARK.READ]);
});
