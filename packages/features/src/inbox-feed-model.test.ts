/** inbox-feed-model.test.ts -- how the Inbox feed lays its cards into Needs you and New and holds them until the reader brings it up to date. */

import assert from "node:assert/strict";
import { test } from "vitest";
import { type InboxRow, inboxRowOf } from "./inbox-digest.js";
import {
  FEED_ENTRY,
  FEED_NEED,
  FEED_NOTHING_LAID,
  FEED_VIEW,
  type FeedNeed,
  type FeedTaskThread,
  feedFresh,
  feedLaidRead,
  feedLay,
} from "./inbox-feed-model.js";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";

const ASKED: FeedNeed = FEED_NEED.ASK;

interface Card {
  readonly key: string;
  readonly activityAt: number;
  readonly unread: boolean;
  readonly due: boolean;
  readonly need?: FeedNeed;
}

function card(key: string, standing: { unread?: boolean; need?: FeedNeed; at?: number }): Card {
  const plain: Card = {
    key,
    activityAt: standing.at ?? 1,
    unread: standing.unread ?? false,
    due: false,
  };

  return standing.need === undefined ? plain : { ...plain, need: standing.need };
}

const keys = (cards: readonly Card[]) => cards.map((each) => each.key);

function layTwice(first: readonly Card[], then: readonly Card[]): ReturnType<typeof feedLay<Card>> {
  const { laid } = feedLay(first, FEED_NOTHING_LAID, FEED_VIEW.INBOX);

  return feedLay(then, laid, FEED_VIEW.INBOX);
}

test("a thread read or answered since the Inbox was laid stays where it stood, kept, until it is laid afresh", () => {
  const first = [card("ask", { need: ASKED, unread: true }), card("reply", { unread: true })];
  const read = [card("ask", {}), card("reply", {})];
  const held = layTwice(first, read);

  assert.deepEqual(keys(held.needsYou), ["ask"]);
  assert.deepEqual(keys(held.fresh), ["reply"]);
  assert.deepEqual([...held.kept].toSorted(), ["ask", "reply"]);
  assert.equal(held.updates, 2);

  const afresh = feedLay(read, FEED_NOTHING_LAID, FEED_VIEW.INBOX);

  assert.deepEqual([...keys(afresh.needsYou), ...keys(afresh.fresh)], []);
  assert.equal(afresh.updates, 0);
});

test("a thread that comes to need the reader stands in Needs you at once, however it was laid", () => {
  const first = [card("thread", { unread: true }), card("quiet", {})];
  const asked = [card("thread", { need: ASKED }), card("quiet", { need: ASKED })];
  const held = layTwice(first, asked);

  assert.deepEqual(keys(held.needsYou), ["thread", "quiet"]);
  assert.deepEqual(keys(held.fresh), []);
  assert.equal(held.kept.size, 0);
});

test("a thread that moved since it was laid counts as an update in the list that shows it", () => {
  const first = [card("moved", { unread: true, at: 1 }), card("still", { at: 1 })];
  const later = [card("moved", { unread: true, at: 5 }), card("still", { at: 1 })];
  const { laid } = feedLay(first, FEED_NOTHING_LAID, FEED_VIEW.INBOX);

  assert.equal(feedLay(later, laid, FEED_VIEW.INBOX).updates, 1);
  assert.equal(feedLay(later, laid, FEED_VIEW.ALL).updates, 1);
  assert.equal(feedLay(first, laid, FEED_VIEW.ALL).updates, 0);
});

test("a list laid as read holds only what needs the reader, and a thread comes back as something new lands on it", () => {
  const unread = [
    card("ask", { need: ASKED, unread: true }),
    card("reply", { unread: true, at: 1 }),
  ];

  const laid = feedLaidRead(unread);
  const stillUnread = feedLay(unread, laid, FEED_VIEW.INBOX);

  assert.deepEqual(keys(stillUnread.needsYou), ["ask"]);
  assert.deepEqual(keys(stillUnread.fresh), []);

  const answered = [card("ask", { need: ASKED }), card("reply", { unread: true, at: 2 })];

  assert.deepEqual(keys(feedLay(answered, laid, FEED_VIEW.INBOX).fresh), ["reply"]);
});

test("a list laid as read lets a mention and a reminder go, and lets in a thread the reader marks unread once its read landed", () => {
  const marked = [
    card("mention", { need: FEED_NEED.MENTION, unread: true }),
    card("reminder", { need: FEED_NEED.REMINDER, unread: true }),
    card("later", { unread: true }),
  ];

  const onItsWay = feedLay(marked, feedLaidRead(marked), FEED_VIEW.INBOX);

  assert.deepEqual([...keys(onItsWay.needsYou), ...keys(onItsWay.fresh)], []);

  const landed = [card("mention", {}), card("reminder", {}), card("later", {})];
  const read = feedLay(landed, onItsWay.laid, FEED_VIEW.INBOX);

  assert.equal(read.kept.size, 0);
  assert.equal(read.updates, 0);

  const unreadAgain = [card("mention", {}), card("reminder", {}), card("later", { unread: true })];

  assert.deepEqual(keys(feedLay(unreadAgain, read.laid, FEED_VIEW.INBOX).fresh), ["later"]);
});

test("a read card a link asks for stands in New only while it is asked for, and counts as no update", () => {
  const read = [card("linked", {})];
  const asked = feedLay(read, FEED_NOTHING_LAID, FEED_VIEW.INBOX, "linked");

  assert.deepEqual(keys(asked.fresh), ["linked"]);
  assert.equal(asked.updates, 0);
  assert.deepEqual(keys(feedLay(read, asked.laid, FEED_VIEW.INBOX).fresh), []);
});

const READER = "user-reader";

function message(id: string, at: number, own: boolean): InboxMessage {
  return own
    ? {
        id,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: READER, name: "Reader" },
        text: "Mine.",
        createdAt: at,
      }
    : { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text: "Theirs.", createdAt: at };
}

function taskThread(thread: readonly InboxMessage[]): FeedTaskThread<undefined, InboxRow> {
  const updatedAt = Math.max(...thread.map((each) => each.createdAt));

  const item: InboxItem = {
    id: "6f1c2a4e-1b9d-4c7e-9a52-3d8e0f4b7c11",
    agentId: "7a2d3b5f-2c0e-4d8f-8b63-4e9f1a5c8d22",
    key: "thread",
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title: "A thread",
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    thread,
    postedAt: 1,
    updatedAt,
  };

  return {
    kind: FEED_ENTRY.TASK_THREAD,
    key: item.id,
    activityAt: updatedAt,
    unread: true,
    due: false,
    holder: undefined,
    item: inboxRowOf(item),
  };
}

test("the replies counted new on a card are those someone else sent since the feed laid it, New standing over the first", () => {
  const before = taskThread([message("1", 10, false)]);
  const { laid } = feedLay([before], FEED_NOTHING_LAID, FEED_VIEW.INBOX);

  const after = taskThread([
    message("1", 10, false),
    message("2", 20, false),
    message("3", 30, true),
    message("4", 40, false),
  ]);

  assert.deepEqual(feedFresh(after, laid, READER), {
    count: 2,
    more: false,
    first: { id: "2", at: 20 },
  });
  assert.equal(feedFresh(after, FEED_NOTHING_LAID, READER), undefined);

  const busy = taskThread([20, 30, 40, 50, 60, 70].map((at) => message(String(at), at, false)));

  assert.equal(feedFresh(busy, laid, READER)?.more, true);
  assert.equal(
    feedFresh(taskThread([message("1", 10, false), message("5", 50, true)]), laid, READER),
    undefined,
  );
});
