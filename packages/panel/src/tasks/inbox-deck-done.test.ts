import {
  DECK_START,
  type DeckCard,
  deckCards,
  deckView,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import { type InboxFields, type InboxRow, inboxRowOf } from "@repo/features/inbox-digest";
import { inboxFeedEntries } from "@repo/features/inbox-feed-model";
import type { InboxAgentHolder, InboxAnyHolder } from "@repo/features/inbox-list-model";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { expect, test } from "vitest";
import { type DeckDoneDoors, finishDeckCard, sendDeckCard } from "./inbox-deck-done.js";
import type { FeedActs } from "./inbox-feed.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";

const NOW = 1_000;

const HOLDER: InboxAgentHolder = {
  agent: { id: "agent-1", name: "Builder", model: "model", workspaceId: "w-1", repository: null },
};

const OPEN_ASK_ITEM: InboxItem = {
  id: "ask",
  agentId: "7a2d3b5f-2c0e-4d8f-8b63-4e9f1a5c8d22",
  key: "ask",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "A thread",
  needsReply: false,
  status: INBOX_STATUS.OPEN,
  thread: [
    {
      id: "a1",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Rotate the keys.",
      createdAt: 10,
      ask: { type: INBOX_ASK.DO, steps: ["Rotate the keys."], status: INBOX_ASK_STATUS.OPEN },
    },
  ],
  postedAt: 1,
  updatedAt: 10,
};

const OPEN_ASK: InboxRow = inboxRowOf(OPEN_ASK_ITEM);

function cardsOf(items: readonly InboxRow[]): readonly DeckCard<InboxAnyHolder, InboxRow>[] {
  return deckCards(
    inboxFeedEntries({
      groups: [{ holder: HOLDER, items }],
      threads: [],
      agents: [],
      readerId: "user-reader",
      now: NOW,
    }),
  );
}

function unasked(): never {
  throw new Error("Done on an open ask reads nothing");
}

const MARKS: InboxReadMarks = {
  onMark: unasked,
  onMarkUnreadFrom: unasked,
  onOpenRead: unasked,
  onMarkAll: unasked,
  onMarkEach: unasked,
};

const ACTS: FeedActs = { marks: MARKS, markAgent: unasked, doneThread: unasked };

interface Resolving {
  readonly items: readonly InboxFields[];
  readonly onRefused: (() => void) | undefined;
}

function dealt() {
  const cards = cardsOf([OPEN_ASK]);
  let deck: InboxDeck = deckView(EMPTY_INBOX_DECK, cards, DECK_START, NOW).deck;
  const card = deckView(deck, cards, DECK_START, NOW).current;
  const resolving: Resolving[] = [];

  if (card === undefined) throw new Error("the open ask was not dealt");

  const doors: DeckDoneDoors = {
    resolve: (items, _words, onRefused) => resolving.push({ items, onRefused }),
    marks: MARKS,
    acts: ACTS,
    onDeck: (change) => {
      deck = change(deck);
    },
  };

  const remaining = (shown = cards) =>
    deckView(deck, shown, DECK_START, NOW).remaining.map(({ key }) => key);

  return { card, doors, resolving, remaining };
}

function pressDone() {
  const { card, doors, resolving, remaining } = dealt();

  finishDeckCard(card, doors);

  return { resolving, remaining };
}

test("Done on an open ask takes its card off the deck before the close comes back", () => {
  const { resolving, remaining } = pressDone();

  expect(resolving.map(({ items }) => items.map(({ id }) => id))).toEqual([["ask"]]);
  expect(remaining()).toEqual([]);
});

test("a refused close puts the card back on the deck", () => {
  const { resolving, remaining } = pressDone();

  for (const { onRefused } of resolving) onRefused?.();

  expect(remaining()).toEqual(["ask"]);
});

test("a reply sent from Focus takes the card off and finishes it once the reply is taken", () => {
  const { card, doors, resolving, remaining } = dealt();
  const settled = sendDeckCard(card, doors, OPEN_ASK.id);

  expect(remaining()).toEqual([]);
  expect(resolving).toEqual([]);

  settled?.(true, { ...OPEN_ASK_ITEM, revision: 2, updatedAt: 20 });

  expect(resolving.map(({ items }) => items.map(({ id, revision }) => [id, revision]))).toEqual([
    [["ask", 2]],
  ]);
  expect(remaining()).toEqual([]);
});

test("an answered ask stays off the deck while the list still shows it open", () => {
  const { card, doors, resolving, remaining } = dealt();
  const settled = sendDeckCard(card, doors, OPEN_ASK.id);

  settled?.(true, {
    ...OPEN_ASK_ITEM,
    revision: 2,
    updatedAt: 20,
    status: INBOX_STATUS.ANSWERED,
    thread: (OPEN_ASK_ITEM.thread ?? []).map((message) =>
      message.ask === undefined
        ? message
        : { ...message, ask: { ...message.ask, status: INBOX_ASK_STATUS.ANSWERED } },
    ),
  });

  expect(resolving).toEqual([]);
  expect(remaining()).toEqual([]);
});

test("a reply that leaves the ask open keeps the card off while its close is on the way", () => {
  const { card, doors, resolving, remaining } = dealt();

  const replied: InboxItem = {
    ...OPEN_ASK_ITEM,
    revision: 2,
    updatedAt: 20,
    thread: [
      ...(OPEN_ASK_ITEM.thread ?? []),
      {
        id: "m1",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: "user-reader", name: "Reader" },
        text: "Which keys?",
        createdAt: 20,
      },
    ],
  };

  sendDeckCard(card, doors, OPEN_ASK.id)?.(true, replied);

  expect(resolving.map(({ items }) => items.map(({ id }) => id))).toEqual([["ask"]]);
  expect(remaining(cardsOf([inboxRowOf(replied)]))).toEqual([]);
});

test("a reply that fails to send puts the card back on the deck", () => {
  const { card, doors, resolving, remaining } = dealt();

  sendDeckCard(card, doors, OPEN_ASK.id)?.(false);

  expect(resolving).toEqual([]);
  expect(remaining()).toEqual(["ask"]);
});
