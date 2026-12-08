// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppHostRead } from "@repo/host/app-state";
import {
  POOL_INDEX,
  POOL_KIND,
  type PoolKindRows,
  type PoolRow,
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
import { type ItemThreadRows, itemThreadDrawn, useItemThreadRows } from "./item-thread-rows.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

type Message = PoolKindRows[typeof POOL_KIND.MESSAGE];

const ITEM: InboxItem = {
  id: "a1b2c3d4-0000-4000-8000-000000000001",
  agentId: "agent-release",
  key: "0001",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "Alerts wired",
  needsReply: false,
  status: INBOX_STATUS.OPEN,
  postedAt: 1_000,
  updatedAt: 1_000,
};

function message(id: string, seq: number, fields: Partial<Message> = {}): Message {
  return {
    id,
    itemId: ITEM.id,
    agentId: ITEM.agentId,
    chatId: null,
    seq,
    clientKey: null,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    userId: null,
    name: null,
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
    createdAt: 1_000 + seq,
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

const reply = (seq: number, refused?: Message["refused"]) =>
  message("reply", seq, {
    clientKey: "key-reply",
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    text: "Ship it",
    createdAt: 5_000,
    ...(refused === undefined ? undefined : { refused }),
  });

const OVERLAY = {
  pending: [{ key: "key-reply", text: "Ship it", attachments: [], at: 5_000 }],
  undelivered: [],
};

test("a reply the overlay and the pool both hold draws once, pending and then in the thread", () => {
  const opener = message("opener", 1);
  const sending = itemThreadDrawn([opener, reply(UNSEQUENCED)], ITEM, OVERLAY);
  const landed = itemThreadDrawn([opener, reply(2)], ITEM, OVERLAY);

  assert.deepEqual(
    {
      sending: [sending.thread.map((each) => each.text), sending.pending.map((each) => each.text)],
      landed: [landed.thread.map((each) => each.text), landed.pending.map((each) => each.text)],
    },
    {
      sending: [["message opener"], ["Ship it"]],
      landed: [["message opener", "Ship it"], []],
    },
  );
});

test("a reply the host refused that the overlay does not hold draws neither pending nor failed", () => {
  const drawn = itemThreadDrawn(
    [reply(UNSEQUENCED, { failure: AGENT_CALL_FAILURE.NOT_FOUND })],
    ITEM,
    { pending: [], undelivered: [] },
  );

  assert.deepEqual(
    { pending: drawn.pending.length, undelivered: drawn.undelivered.length },
    { pending: 0, undelivered: 0 },
  );
});

test("a reply the service took that has not landed draws as sending from its pool row, pictures included, and an unsent row draws only from the outbox", () => {
  const sending = message("reply", UNSEQUENCED, {
    clientKey: "key-shot",
    delivered: true,
    attachments: [
      { name: "shot.png", mediaType: "image/png", url: "data:image/png;base64,iVBORw0KGgo=" },
    ],
  });

  const drawn = itemThreadDrawn([sending, reply(UNSEQUENCED)], ITEM, {
    pending: [],
    undelivered: [],
  });

  assert.deepEqual(
    drawn.pending.map((each) => each.attachments.map(({ name, data }) => [name, data])),
    [[["shot.png", "iVBORw0KGgo="]]],
  );
});

test("a first pool window with nothing sequenced keeps the carried thread, and a reply it holds draws once", () => {
  const carried: InboxItem = {
    ...ITEM,
    thread: [
      { id: "opener", author: INBOX_MESSAGE_AUTHOR.AGENT, text: "Which branch?", createdAt: 1_000 },
      {
        id: "landed",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: "Ship it",
        clientKey: "key-reply",
        createdAt: 5_000,
      },
    ],
  };

  const drawn = itemThreadDrawn([reply(UNSEQUENCED)], carried, OVERLAY);

  assert.deepEqual(
    { thread: drawn.thread.map((each) => each.text), pending: drawn.pending.length },
    { thread: ["Which branch?", "Ship it"], pending: 0 },
  );
});

test("a chat ask kept on its chat row draws the Inbox's words, its pictures inline, and a row with none draws its own words", () => {
  const inline = "Drafted.\n\n![Notes](https://vespin.dev/acme/files/notes)\n\nShip it?";

  const asking = message("asking", 1, {
    chatId: "6f7a8b9c",
    text: "Drafted.\n\nShip it?",
    itemText: inline,
  });

  const drawn = itemThreadDrawn([asking, message("follow", 2)], ITEM, OVERLAY);

  assert.deepEqual(
    drawn.thread.map((each) => each.text),
    [inline, "message follow"],
  );
});

test("the answer box answers against the item as carried until the pool holds a sequenced row", () => {
  const sending = itemThreadDrawn([reply(UNSEQUENCED)], ITEM, OVERLAY);
  const landed = itemThreadDrawn([message("opener", 1)], ITEM, OVERLAY);

  assert.deepEqual(
    {
      sending: sending.answering === ITEM,
      landed: landed.answering.thread?.map((each) => each.text),
    },
    { sending: true, landed: ["message opener"] },
  );
});

const OTHER = "b2c3d4e5-0000-4000-8000-000000000002";
const document = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });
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

function holding(items: Readonly<Record<string, AppHostRead<readonly PoolRow[]>>>) {
  writeAppState({
    ...document,
    [LIVE_READ.POOL_ROWS]: { [POOL_KIND.MESSAGE]: { [POOL_INDEX.ITEM]: items } },
  });
}

function Drawing({ itemId, draws }: { itemId: string; draws: ItemThreadRows[] }): null {
  draws.push(useItemThreadRows(itemId));

  return null;
}

async function drawnFor(itemId: string, draws: ItemThreadRows[]): Promise<void> {
  root ??= createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(
      withQueryClient(
        createElement(
          Fragment,
          null,
          createElement(LiveReadSubscription),
          createElement(Drawing, { itemId, draws }),
        ),
      ),
    );
  });
  await settleQueries();
}

test("a pane moved to an ask the device has not read draws none of the last ask's messages", async () => {
  fakeActPort({ [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined) });
  holding({ [ITEM.id]: { rows: [message("opener", 1)] } });
  const draws: ItemThreadRows[] = [];

  await drawnFor(ITEM.id, draws);
  await drawnFor(OTHER, draws);

  assert.equal(draws.at(-1)?.rows, undefined);
});

test("an ask whose device read failed offers a retry that reads it again", async () => {
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.POOL_ROWS_RETRY]: async ({ kind, index, value }) => {
      if (kind === POOL_KIND.MESSAGE && index === POOL_INDEX.ITEM && value === ITEM.id) {
        holding({ [ITEM.id]: { rows: [message("opener", 1)] } });
      }
    },
  });
  holding({ [ITEM.id]: { failed: true } });
  const draws: ItemThreadRows[] = [];

  await drawnFor(ITEM.id, draws);
  await act(async () => draws.at(-1)?.older.retry());
  await settleQueries();

  assert.deepEqual(
    { failed: draws.at(-1)?.older.failed, rows: draws.at(-1)?.rows?.map(({ id }) => id) },
    { failed: false, rows: ["opener"] },
  );
});

test("an earlier page that failed on one ask leaves the next ask free to page", async () => {
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.POOL_ROWS_OLDER]: () => Promise.reject(new Error("offline")),
  });
  holding({
    [ITEM.id]: { rows: [message("opener", 1)] },
    [OTHER]: { rows: [message("other", 2, { itemId: OTHER })] },
  });
  const draws: ItemThreadRows[] = [];

  await drawnFor(ITEM.id, draws);
  await act(async () => draws.at(-1)?.older.load?.());
  await settleQueries();
  const failedHere = draws.at(-1)?.older.failed;
  await drawnFor(OTHER, draws);

  assert.deepEqual(
    {
      failedHere,
      failedNext: draws.at(-1)?.older.failed,
      offered: draws.at(-1)?.older.load !== undefined,
    },
    { failedHere: true, failedNext: false, offered: true },
  );
});

test("an ask read to its start offers earlier messages again once it is opened anew", async () => {
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.POOL_ROWS_OLDER]: () => Promise.resolve({ more: false }),
  });
  holding({
    [ITEM.id]: { rows: [message("opener", 1)] },
    [OTHER]: { rows: [message("other", 2, { itemId: OTHER })] },
  });
  const draws: ItemThreadRows[] = [];

  await drawnFor(ITEM.id, draws);
  await act(async () => draws.at(-1)?.older.load?.());
  await settleQueries();
  const wholeHere = draws.at(-1)?.older.load === undefined;
  await drawnFor(OTHER, draws);
  await drawnFor(ITEM.id, draws);

  assert.deepEqual(
    { wholeHere, offeredAgain: draws.at(-1)?.older.load !== undefined },
    { wholeHere: true, offeredAgain: true },
  );
});
