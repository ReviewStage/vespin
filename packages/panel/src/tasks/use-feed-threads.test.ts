// @vitest-environment jsdom

import assert from "node:assert/strict";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import {
  POOL_INDEX,
  POOL_KIND,
  type PoolKindRows,
  type PoolRowsOlder,
  UNSEQUENCED,
} from "@repo/host/pool-rows";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { LiveReadSubscription } from "../live-reads.js";
import { fakeActPort, heldUntilClosed } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { type FeedThreads, useFeedThreads } from "./use-feed-threads.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

type Thread = PoolKindRows[typeof POOL_KIND.MANAGER_THREAD];

type Message = Thread["root"];

const MANAGER = "manager-release";

const READER = "user-dana";

const document = signedInAs({ id: READER, email: "dana@example.com", name: "Dana" });

function message(id: string, seq: number, threadRoot: string | null = null): Message {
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
    threadRoot,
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
    topLevel: threadRoot === null,
  };
}

function thread(root: string, replies: readonly Message[]): Thread {
  const latestSeq = Math.max(1, ...replies.map((reply) => reply.seq));

  return {
    id: root,
    rootMessageId: root,
    agentId: MANAGER,
    rootId: `chat-${root}`,
    rootSeq: 1,
    latestSeq,
    replyCount: replies.length,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: latestSeq,
    unread: true,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root: message(root, 1),
    replies,
  };
}

const replies = [2, 3, 4, 5].map((seq) => message(`r${seq}`, seq, "chat-one"));

const QUEUED = { ...message("local-queued", UNSEQUENCED, "chat-one"), clientKey: "key-queued" };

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

async function drawn(rows: readonly Thread[]): Promise<FeedThreads[]> {
  const draws: FeedThreads[] = [];

  function Drawing(): null {
    draws.push(useFeedThreads(READER, undefined));

    return null;
  }

  writeAppState({
    ...document,
    syncApplied: [SYNC_FAMILY.MESSAGES.switch],
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MANAGER_THREAD]: { [POOL_INDEX.WHOLE]: { [READER]: { rows } } },
    },
  });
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

test("under device messages the threads list draws the device's thread rows with their latest replies, and older pages stop once the device says it holds the end", async () => {
  const asked: PoolRowsOlder[] = [];

  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.POOL_ROWS_OLDER]: (key) => {
      asked.push(key);

      return Promise.resolve({ more: false });
    },
  });

  const draws = await drawn([thread("one", [...replies, QUEUED]), thread("two", [])]);
  const held = draws.at(-1);

  assert.equal(held?.pending, false);
  assert.deepEqual(
    held?.threads.map((shown) => ({
      root: shown.root.id,
      replies: shown.replies.map((reply) => reply.id),
      earlier: shown.askedEarlier.map((reply) => reply.id),
    })),
    [
      { root: "chat-one", replies: ["chat-r3", "chat-r4", "chat-r5"], earlier: ["chat-r2"] },
      { root: "chat-two", replies: [], earlier: [] },
    ],
  );

  await act(async () => held?.older?.());
  await settleQueries();

  assert.deepEqual(asked, [
    { kind: POOL_KIND.MANAGER_THREAD, index: POOL_INDEX.WHOLE, value: READER },
  ]);
  assert.equal(draws.at(-1)?.older, undefined);
});
