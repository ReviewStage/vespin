/** inbox-feed-model.test.ts -- how the Inbox feed lays its cards into Needs you and New and holds them until the reader brings it up to date. */

import assert from "node:assert/strict";
import { test } from "vitest";
import {
  FEED_NEED,
  FEED_NOTHING_LAID,
  FEED_VIEW,
  type FeedNeed,
  feedLaidRead,
  feedLay,
} from "./inbox-feed-model.js";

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
