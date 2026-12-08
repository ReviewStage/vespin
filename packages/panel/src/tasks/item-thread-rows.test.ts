import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { type POOL_KIND, type PoolKindRows, UNSEQUENCED } from "@repo/host/pool-rows";
import { test } from "vitest";
import { itemThreadDrawn } from "./item-thread-rows.js";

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

test("a reply the host refused draws once, as undelivered and not pending", () => {
  const drawn = itemThreadDrawn(
    [reply(UNSEQUENCED, { failure: AGENT_CALL_FAILURE.NOT_FOUND })],
    ITEM,
    OVERLAY,
  );

  assert.deepEqual(
    {
      pending: drawn.pending.length,
      undelivered: drawn.undelivered.map((each) => [each.key, each.failed?.failure]),
    },
    { pending: 0, undelivered: [["key-reply", AGENT_CALL_FAILURE.NOT_FOUND]] },
  );
});
