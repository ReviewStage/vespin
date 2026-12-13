import { describe, expect, test } from "vitest";
import {
  DECK_DONE,
  DECK_START,
  type DeckCard,
  deckCards,
  deckDone,
  deckHandled,
  deckPlaceOf,
  deckStep,
  deckUnhandled,
  deckView,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "./inbox-deck-model.js";
import { type InboxRow, inboxRowOf } from "./inbox-digest.js";
import { inboxFeedEntries } from "./inbox-feed-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
  type InboxStatus,
} from "./inbox-wire.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";
import type { ManagerThreadView } from "./manager-threads-live.js";

const READER = "user-reader";
const NOW = 1_000;

function said(id: string, at: number): InboxMessage {
  return { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text: "Theirs.", createdAt: at };
}

function asked(id: string, at: number): InboxMessage {
  return {
    ...said(id, at),
    ask: { type: INBOX_ASK.DO, steps: ["Rotate the keys."], status: INBOX_ASK_STATUS.OPEN },
  };
}

function item(
  id: string,
  thread: readonly InboxMessage[],
  standing: { status?: InboxStatus; unread?: boolean; remindAt?: number } = {},
): InboxRow {
  const whole: InboxItem = {
    id,
    agentId: "7a2d3b5f-2c0e-4d8f-8b63-4e9f1a5c8d22",
    key: id,
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title: "A thread",
    needsReply: false,
    status: standing.status ?? INBOX_STATUS.OPEN,
    thread,
    postedAt: 1,
    updatedAt: Math.max(...thread.map((each) => each.createdAt)),
    ...(standing.unread === undefined ? undefined : { unread: standing.unread }),
    ...(standing.remindAt === undefined ? undefined : { remindAt: standing.remindAt }),
  };

  return inboxRowOf(whole);
}

function managerThread(unread: boolean): ManagerThreadView {
  return {
    agentId: "manager",
    rootId: "root",
    rootSeq: 1,
    latestSeq: 1,
    replyCount: 0,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: 20,
    doneThrough: null,
    unread,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root: {
      id: "root",
      agentId: "manager",
      seq: 1,
      clientKey: "root",
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: "Shipped the fix.",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: 1,
      editedAt: null,
    },
    replies: [],
    askedEarlier: [],
  };
}

function cardsOf(
  items: readonly InboxRow[],
  threads: readonly ManagerThreadView[] = [],
): readonly DeckCard<undefined, InboxRow>[] {
  return deckCards(
    inboxFeedEntries({
      groups: [{ holder: undefined, items }],
      threads,
      agents: [],
      readerId: READER,
      now: NOW,
    }),
  );
}

function shown(deck: InboxDeck, cards: readonly DeckCard<undefined, InboxRow>[]) {
  const view = deckView(deck, cards, DECK_START, NOW);

  return { deck: view.deck, keys: view.remaining.map((card) => card.key), view };
}

describe("Done", () => {
  test("closes an open ask unanswered, and the card comes back when the close is refused", () => {
    const open = item("ask", [asked("a1", 10)]);
    const { deck, view } = shown(EMPTY_INBOX_DECK, cardsOf([open]));
    const card = view.current;

    expect(card === undefined ? undefined : deckDone(card)).toEqual({
      kind: DECK_DONE.RESOLVE,
      items: [open],
    });

    const closed = item("ask", [said("a1", 10)], { status: INBOX_STATUS.CLOSED });

    expect(shown(deck, cardsOf([closed])).keys).toEqual([]);
    expect(shown(deck, cardsOf([open])).keys).toEqual(["ask"]);
  });

  test("marks a card with nothing to resolve read", () => {
    const answered = item("done", [said("m1", 10)], {
      status: INBOX_STATUS.ANSWERED,
      unread: true,
    });

    const card = shown(EMPTY_INBOX_DECK, cardsOf([answered])).view.current;

    expect(card === undefined ? undefined : deckDone(card)).toEqual({
      kind: DECK_DONE.READ,
      items: [answered],
      thread: undefined,
    });
  });
});

test("Later leaves the deck only while the item is put off, so a refused Later brings the card back", () => {
  const open = item("ask", [asked("a1", 10)]);
  const { deck } = shown(EMPTY_INBOX_DECK, cardsOf([open]));
  const later = item("ask", [asked("a1", 10)], { remindAt: NOW + 60_000 });

  expect(shown(deck, cardsOf([later])).keys).toEqual([]);
  expect(shown(deck, cardsOf([open])).keys).toEqual(["ask"]);
});

test("a card handled on one ask comes back when the same item asks again", () => {
  const answered = item("thread", [said("m1", 10)], {
    status: INBOX_STATUS.ANSWERED,
    unread: true,
  });

  const { deck, view } = shown(EMPTY_INBOX_DECK, cardsOf([answered]));
  const card = view.current;

  if (card === undefined) throw new Error("the answered card was not admitted");
  const handled = deckHandled(deck, card);

  expect(shown(handled, cardsOf([answered])).keys).toEqual([]);
  expect(shown(deckUnhandled(handled, card), cardsOf([answered])).keys).toEqual(["thread"]);

  const askedAgain = item("thread", [said("m1", 10), asked("a2", 20)]);

  expect(shown(handled, cardsOf([askedAgain])).keys).toEqual(["thread"]);
});

test("a Manager thread with no Inbox item joins the deck, in the order it is handed", () => {
  const open = item("ask", [asked("a1", 10)]);
  const cards = cardsOf([open], [managerThread(true)]);

  expect(shown(EMPTY_INBOX_DECK, cards).keys).toEqual(["ask", "1"]);
  expect(shown(EMPTY_INBOX_DECK, cards.toReversed()).keys).toEqual(["1", "ask"]);
  expect(shown(EMPTY_INBOX_DECK, cardsOf([], [managerThread(false)])).keys).toEqual([]);
});

test("the place stays on its card as a card ahead of it leaves, and a step wraps around the deck", () => {
  const rows = ["one", "two", "three"].map((id, at) => item(id, [asked(`${id}-ask`, at + 10)]));
  const first = deckView(EMPTY_INBOX_DECK, cardsOf(rows), DECK_START, NOW);
  const onThree = deckPlaceOf(first.remaining, 2) ?? DECK_START;
  const answered = item("one", [said("one-ask", 10)], { status: INBOX_STATUS.ANSWERED });
  const after = deckView(first.deck, cardsOf([answered, ...rows.slice(1)]), onThree, NOW);

  expect(after.current?.key).toBe("three");
  expect([after.settled, after.whole]).toEqual([1, 3]);
  expect(deckStep(after.remaining, after.at, 1)).toEqual({ key: "two", index: 0 });
});

describe("the card on show stays on show", () => {
  const LATER = NOW + 60_000;
  const DUE = NOW + 120_000;

  function cardsAt(items: readonly InboxRow[], now: number) {
    return deckCards(
      inboxFeedEntries({
        groups: [{ holder: undefined, items }],
        threads: [],
        agents: [],
        readerId: READER,
        now,
      }),
    );
  }

  test("a card put off and come due again queues behind the card being read", () => {
    const asking = item("later", [asked("l1", 10)]);
    const open = item("open", [asked("o1", 20)]);
    const first = deckView(EMPTY_INBOX_DECK, cardsAt([asking, open], NOW), DECK_START, NOW);

    expect(first.current?.key).toBe("later");

    const putOff = item("later", [asked("l1", 10)], { remindAt: LATER });
    const onOpen = deckView(first.deck, cardsAt([putOff, open], NOW), first.place, NOW);

    expect(onOpen.current?.key).toBe("open");

    const due = deckView(onOpen.deck, cardsAt([putOff, open], DUE), onOpen.place, DUE);

    expect(due.current?.key).toBe("open");
    expect(due.remaining.map((card) => card.key)).toEqual(["open", "later"]);
  });

  test("a card answered earlier that asks again queues behind the card being read", () => {
    const one = item("one", [asked("one-ask", 10)]);
    const two = item("two", [asked("two-ask", 20)]);
    const first = deckView(EMPTY_INBOX_DECK, cardsOf([one, two]), DECK_START, NOW);
    const answered = item("one", [said("one-ask", 10)], { status: INBOX_STATUS.ANSWERED });
    const onTwo = deckView(first.deck, cardsOf([answered, two]), first.place, NOW);

    expect(onTwo.current?.key).toBe("two");

    const askedAgain = item("one", [said("one-ask", 10), asked("one-again", 30)]);
    const after = deckView(onTwo.deck, cardsOf([askedAgain, two]), onTwo.place, NOW);

    expect(after.current?.key).toBe("two");
    expect(after.remaining.map((card) => card.key)).toEqual(["two", "one"]);
  });

  test("a card whose Done is refused comes back behind the card being read", () => {
    const read = item("read", [said("r1", 10)], { status: INBOX_STATUS.ANSWERED, unread: true });
    const open = item("open", [asked("o1", 20)]);
    const cards = cardsOf([read, open]);
    const first = deckView(EMPTY_INBOX_DECK, cards, DECK_START, NOW);
    const card = first.current;

    if (card === undefined) throw new Error("no card was admitted");
    const onOpen = deckView(deckHandled(first.deck, card), cards, first.place, NOW);

    expect(onOpen.current?.key).toBe("open");

    const refused = deckView(deckUnhandled(onOpen.deck, card), cards, onOpen.place, NOW);

    expect(refused.current?.key).toBe("open");
    expect(refused.remaining.map((each) => each.key)).toEqual(["open", "read"]);
  });

  test("a new card and a reordered feed leave the card being read in place", () => {
    const rows = ["one", "two"].map((id, at) => item(id, [asked(`${id}-ask`, at + 10)]));
    const first = deckView(EMPTY_INBOX_DECK, cardsOf(rows), DECK_START, NOW);
    const arrived = item("three", [asked("three-ask", 40)]);
    const after = deckView(first.deck, cardsOf([arrived, ...rows].toReversed()), first.place, NOW);

    expect(after.current?.key).toBe("one");
    expect(after.remaining.map((card) => card.key)).toEqual(["one", "two", "three"]);
  });
});
