// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { SURFACE_KIND, SURFACE_PLATFORM } from "@repo/features/surface-open";
import { ACT_KIND } from "@repo/host/acts";
import {
  POOL_INDEX,
  POOL_KIND,
  type PoolKindRows,
  type PoolRowsOlder,
  UNSEQUENCED,
} from "@repo/host/pool-rows";
import { KeptPane } from "@repo/ui";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { LiveReadSubscription } from "../live-reads.js";
import type { PanelSpan } from "../panel-spans.js";
import { installSurfaceOpenRecorder } from "../surface-open-span.js";
import { fakeActPort, heldUntilClosed } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { type ThreadRows, useMessagesOpenSpan, useThreadRows } from "./thread-rows.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

type Message = PoolKindRows[typeof POOL_KIND.MESSAGE];

const MANAGER = "manager-release";

const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

function message(id: string, seq: number, fields: Partial<Message> = {}): Message {
  return {
    id,
    itemId: null,
    agentId: MANAGER,
    chatId: `chat-${id}`,
    seq,
    clientKey: `key-${id}`,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    userId: null,
    name: "Release manager",
    text: `message ${id}`,
    ask: null,
    answers: null,
    addresseeId: null,
    addresseeName: null,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    growing: false,
    createdAt: 1_800_000_000_000 + seq,
    editedAt: null,
    reactionKinds: [],
    reactionCounts: [],
    reactionsReacted: [],
    reactionEmoji: [],
    reactorKinds: [],
    reactorNames: [],
    reactorUserIds: [],
    pinnedAt: null,
    pinnedByName: null,
    thread: null,
    slackMirrored: false,
    files: [],
    topLevel: true,
    ...fields,
  };
}

const ASKED = message("m1", 1, { text: "Cut the release?" });

const ANSWERED = message("m2", 2, {
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  userId: "user-dana",
  name: "Dana",
  text: "Yes, cut it.",
});

const QUEUED = message("local-queued", UNSEQUENCED, {
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  userId: "user-dana",
  name: "Dana",
  clientKey: "key-queued",
  text: "Ship it once CI is green.",
  createdAt: 1_800_000_000_003,
});

const REFUSED = message("local-refused", UNSEQUENCED, {
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  userId: "user-dana",
  name: "Dana",
  clientKey: "key-refused",
  text: "And tag it.",
  createdAt: 1_800_000_000_004,
  refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
  attachments: [
    { name: "shot.png", mediaType: "image/png", url: "data:image/png;base64,AAAA" },
    { name: "Screen Recording.mov", mediaType: "video/mp4", url: "" },
    { name: "Screen Recording.mov", mediaType: "video/mp4", url: "" },
  ],
  uploads: [
    {
      name: "Screen Recording.mov",
      mediaType: "video/mp4",
      upload: "signed-first",
      byteCount: 52_428_800,
    },
    {
      name: "Screen Recording.mov",
      mediaType: "video/mp4",
      upload: "signed-second",
      byteCount: 31_457_280,
    },
  ],
});

type ChatOlder = { readonly agentId: string; readonly before: number };

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

function withChat(rows: readonly Message[]) {
  return {
    ...document,
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows } } },
    },
  };
}

async function drawn(rows: readonly Message[]): Promise<ThreadRows<ChatOlder>[]> {
  const draws: ThreadRows<ChatOlder>[] = [];

  function Drawing(): null {
    draws.push(useThreadRows<ChatOlder>(POOL_INDEX.CHAT, MANAGER));

    return null;
  }

  writeAppState(withChat(rows));
  root = createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(LiveReadSubscription), createElement(Drawing)),
      ),
    );
  });
  await settleQueries();

  return draws;
}

test("a Manager's chat draws its kept messages newest first, a queued send as pending and a refused one as failed with the files it sends again", async () => {
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
  });

  const draws = await drawn([REFUSED, QUEUED, ANSWERED, ASKED]);
  const chat = draws.at(-1)?.chat;

  assert.deepEqual(
    chat?.messages.map(({ id, text, authorKind }) => ({ id, text, authorKind })),
    [
      { id: "chat-m2", text: "Yes, cut it.", authorKind: MANAGER_CHAT_AUTHOR.PERSON },
      { id: "chat-m1", text: "Cut the release?", authorKind: MANAGER_CHAT_AUTHOR.AGENT },
    ],
  );
  assert.deepEqual(
    chat?.sending?.map(({ clientKey, refused }) => ({ clientKey, failed: refused !== undefined })),
    [
      { clientKey: "key-queued", failed: false },
      { clientKey: "key-refused", failed: true },
    ],
  );
  assert.deepEqual(chat?.sending?.[1]?.attachments, [
    { name: "shot.png", mediaType: "image/png", data: "AAAA" },
    {
      name: "Screen Recording.mov",
      mediaType: "video/mp4",
      upload: "signed-first",
      byteCount: 52_428_800,
    },
    {
      name: "Screen Recording.mov",
      mediaType: "video/mp4",
      upload: "signed-second",
      byteCount: 31_457_280,
    },
  ]);
  assert.equal(chat?.before, 1);
});

test("a Manager's ask kept on its own chat row draws once in the chat and stands as its item's ask", async () => {
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
  });

  const asking = message("m1", 1, {
    itemId: "item-1",
    text: "Cut the release?",
    ask: { type: INBOX_ASK.DECIDE, status: INBOX_ASK_STATUS.OPEN, options: [{ label: "Cut" }] },
    item: {
      id: "item-1",
      agentId: MANAGER,
      key: "chat-m1",
      title: "Cut the release?",
      revision: 1,
      status: INBOX_STATUS.OPEN,
      closedReason: null,
      closedBy: null,
      settledAt: null,
      updatedAt: 1_800_000_000_001,
    },
  });

  const chat = (await drawn([asking])).at(-1)?.chat;

  assert.deepEqual(
    chat?.messages.map(({ id }) => id),
    ["chat-m1"],
  );
  assert.deepEqual(
    chat?.asks?.map(({ key, status, thread }) => ({
      key,
      status,
      thread: (thread ?? []).map(({ id, ask }) => ({ id, asked: ask?.status })),
    })),
    [
      {
        key: "chat-m1",
        status: INBOX_STATUS.OPEN,
        thread: [{ id: "m1", asked: INBOX_ASK_STATUS.OPEN }],
      },
    ],
  );
});

test("a Manager's ask leaves an unsequenced or refused local answer out of its landed thread", async () => {
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
  });

  const asking = message("m1", 1, {
    itemId: "item-1",
    text: "Approve to merge?",
    ask: {
      type: INBOX_ASK.DECIDE,
      status: INBOX_ASK_STATUS.OPEN,
      options: [{ label: "Approve to merge" }, { label: "Request changes" }],
      recommended: "Approve to merge",
    },
    item: {
      id: "item-1",
      agentId: MANAGER,
      key: "chat-m1",
      title: "Approve to merge?",
      revision: 1,
      status: INBOX_STATUS.OPEN,
      closedReason: null,
      closedBy: null,
      settledAt: null,
      updatedAt: 1_800_000_000_001,
    },
  });

  const refusedAnswer = message("local-answer", UNSEQUENCED, {
    itemId: "item-1",
    agentId: null,
    chatId: null,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    text: "",
    answers: { ask: "m1", reply: INBOX_REPLY.CHOSE, choices: ["Approve to merge"] },
    createdAt: 1_800_000_000_002,
    refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
  });

  const chat = (await drawn([asking, refusedAnswer])).at(-1)?.chat;

  expect(chat?.asks?.[0]?.thread?.map(({ id }) => id)).toEqual(["m1"]);
});

test("reading earlier from the device's pool stops offering older once the thread holds its start", async () => {
  const asked: PoolRowsOlder[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.POOL_ROWS_OLDER]: (key) => {
      asked.push(key);

      return Promise.resolve({ more: false });
    },
  });

  const draws = await drawn([ANSWERED, ASKED]);

  await act(async () => draws.at(-1)?.older.mutate({ agentId: MANAGER, before: 1 }));
  await settleQueries();

  assert.deepEqual(asked, [{ kind: POOL_KIND.MESSAGE, index: POOL_INDEX.CHAT, value: MANAGER }]);
  assert.equal(draws.at(-1)?.chat?.before, undefined);
});

function OpenSpan(): null {
  useMessagesOpenSpan({
    shown: true,
    subject: MANAGER,
    kind: SURFACE_KIND.CHAT,
    switched: false,
    heldSome: true,
    heldNewest: true,
    rows: 3,
  });

  return null;
}

test("a kept chat records an open each time it is shown again", () => {
  const recorded: PanelSpan[] = [];
  const uninstall = installSurfaceOpenRecorder((span) => recorded.push(span), SURFACE_PLATFORM.WEB);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });
  root = createRoot(globalThis.document.createElement("div"));

  const draw = (shown: boolean) =>
    act(() => root?.render(createElement(KeptPane, { shown, children: createElement(OpenSpan) })));

  draw(true);
  draw(false);
  assert.equal(recorded.length, 1);

  draw(true);
  assert.equal(recorded.length, 2);
  uninstall();
});
