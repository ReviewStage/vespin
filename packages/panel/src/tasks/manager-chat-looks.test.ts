// @vitest-environment jsdom

import assert from "node:assert/strict";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { READ_MARK, type ReadMark } from "@repo/features/read-mark";
import { ACT_KIND } from "@repo/host/acts";
import { KeptPane } from "@repo/ui";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import {
  type ManagerChatMark,
  useManagerChatLooks,
  useManagerThreadLooks,
} from "./manager-chat-looks.js";

const MANAGER = "agent-manager";

const SAID: ManagerChatLiveMessage = {
  id: "message-2",
  seq: 2,
  clientKey: "key-2",
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Release manager",
  text: "Step 2.",
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 2,
  editedAt: null,
};

let root: Root | undefined;

let chatMark: ManagerChatMark | undefined;

interface Said {
  readonly saidAt: number;
  readonly readThrough: number;
}

function ChatLooks({ saidAt, readThrough }: Said) {
  chatMark = useManagerChatLooks(MANAGER, { saidAt, readThrough });

  return null;
}

function ThreadLooks({ saidAt }: Said) {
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

async function draw(
  looks: keyof typeof LOOKS,
  shown: boolean,
  saidAt: number,
  readThrough = 1,
): Promise<void> {
  act(() =>
    root?.render(
      withQueryClient(
        createElement(KeptPane, {
          shown,
          children: createElement(LOOKS[looks], { saidAt, readThrough }),
        }),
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
  chatMark = undefined;
  vi.restoreAllMocks();
});

test("a kept chat marks nothing while hidden and opens again when shown", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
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

  await draw("chat", true, 6);
  assert.deepEqual(marks, [
    READ_MARK.READ,
    READ_MARK.SEEN,
    READ_MARK.SEEN,
    READ_MARK.READ,
    READ_MARK.SEEN,
  ]);
});

function refusedUnread(marks: ReadMark[]) {
  let refuse: (() => void) | undefined;

  fakeActs({
    act: (request) => {
      if (request.kind !== ACT_KIND.AGENTS_MARK_READ) {
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: {} });
      }

      marks.push(request.payload.readMark);

      if (request.payload.readMark !== READ_MARK.UNREAD) {
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: {} });
      }

      return new Promise((answer) => {
        refuse = () => answer({ status: FAKE_ANSWER.REFUSED, reason: "Not now." });
      });
    },
  });

  root = createRoot(document.body.appendChild(document.createElement("div")));

  return { refuse: () => refuse?.() };
}

test("a mark-unread refused after its chat is hidden marks nothing read", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const marks: ReadMark[] = [];
  const unread = refusedUnread(marks);
  await draw("chat", true, 2);
  act(() => chatMark?.markUnread?.(SAID));
  await settleQueries();
  await draw("chat", false, 2);
  act(() => unread.refuse());
  await settleQueries();

  assert.deepEqual(marks, [READ_MARK.READ, READ_MARK.UNREAD]);
});

test("a mark-unread refused after its chat is shown again keeps the new visit's line", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const unread = refusedUnread([]);
  await draw("chat", true, 2);
  act(() => chatMark?.markUnread?.(SAID));
  await settleQueries();
  await draw("chat", false, 2);
  await draw("chat", true, 1);
  act(() => unread.refuse());
  await settleQueries();

  assert.equal(chatMark?.newAfter, undefined);
});

function lookAway(away: boolean): void {
  vi.spyOn(document, "hasFocus").mockReturnValue(!away);
  act(() => window.dispatchEvent(new Event(away ? "blur" : "focus")));
}

test("a chat in an unfocused window marks nothing, draws the New line when looked at again, and drops it on a later look with nothing new", async () => {
  const marks = recordedMarks();
  lookAway(false);
  await draw("chat", true, 2, 2);
  lookAway(true);
  await draw("chat", true, 3, 2);
  await draw("chat", true, 4, 2);

  expect(marks).toEqual([READ_MARK.READ]);
  expect(chatMark?.newAfter).toBeUndefined();

  lookAway(false);
  await settleQueries();

  expect(marks).toEqual([READ_MARK.READ, READ_MARK.SEEN]);
  expect(chatMark?.newAfter).toBe(2);

  await draw("chat", true, 4, 4);
  lookAway(true);
  lookAway(false);
  await settleQueries();

  expect(chatMark?.newAfter).toBeUndefined();
});

test("a chat shown in an unfocused window draws the New line over what landed before the first look", async () => {
  const marks = recordedMarks();
  lookAway(true);
  await draw("chat", true, 2, 2);
  await draw("chat", true, 3, 2);

  expect(marks).toEqual([]);

  lookAway(false);
  await settleQueries();

  expect(marks).toEqual([READ_MARK.READ]);
  expect(chatMark?.newAfter).toBe(2);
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
