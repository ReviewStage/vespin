import {
  DECK_START,
  type DeckCard,
  deckCards,
  deckView,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "@repo/features/inbox-deck-model";
import { type InboxFields, type InboxRow, inboxRowOf } from "@repo/features/inbox-digest";
import { FEED_ENTRY, inboxFeedEntries } from "@repo/features/inbox-feed-model";
import type { InboxAgentHolder, InboxAnyHolder } from "@repo/features/inbox-list-model";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { expect, test } from "vitest";
import { deckCardLater, finishDeckCard, laterDeckCard } from "./inbox-deck-done.js";
import type { FeedActs } from "./inbox-feed.js";
import type { MessageLater } from "./message-later.js";
import type { InboxReadMarks } from "./use-inbox-read-marks.js";

const NOW = 1_000;

const HOLDER: InboxAgentHolder = {
  agent: { id: "agent-1", name: "Builder", model: "model", workspaceId: "w-1", repository: null },
};

const OPEN_ASK: InboxRow = inboxRowOf({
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
});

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

function pressDone() {
  const cards = cardsOf([OPEN_ASK]);
  let deck: InboxDeck = deckView(EMPTY_INBOX_DECK, cards, DECK_START, NOW).deck;
  const card = deckView(deck, cards, DECK_START, NOW).current;
  const resolving: Resolving[] = [];

  if (card === undefined) throw new Error("the open ask was not dealt");

  finishDeckCard(card, {
    resolve: (items, _words, onRefused) => resolving.push({ items, onRefused }),
    marks: MARKS,
    acts: ACTS,
    onDeck: (change) => {
      deck = change(deck);
    },
  });

  const remaining = () => deckView(deck, cards, DECK_START, NOW).remaining.map(({ key }) => key);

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

test("Later on a card sets its open ask aside and takes the card off the deck", () => {
  const cards = cardsOf([OPEN_ASK]);
  let deck: InboxDeck = deckView(EMPTY_INBOX_DECK, cards, DECK_START, NOW).deck;
  const card = deckView(deck, cards, DECK_START, NOW).current;
  const put: { readonly itemId: string; readonly until: number | null }[] = [];

  if (card === undefined) throw new Error("the open ask was not dealt");

  const laterOf = (itemId: string): MessageLater => ({
    held: false,
    at: undefined,
    onLater: (until) => put.push({ itemId, until }),
    onRemove: unasked,
    mark: undefined,
  });

  const later = deckCardLater(card, {
    itemLaters: (item) => laterOf(item.id),
    messageLaters: unasked,
  });

  if (later === undefined) throw new Error("the card offered no Later");

  laterDeckCard(card, later, (change) => {
    deck = change(deck);
  });

  expect(put).toEqual([{ itemId: "ask", until: null }]);
  expect(deckView(deck, cards, DECK_START, NOW).remaining).toEqual([]);
});

test("Later on a Manager thread sets aside its open ask, not a newer closed one", () => {
  const closed: InboxRow = {
    ...OPEN_ASK,
    id: "closed",
    key: "closed",
    status: INBOX_STATUS.CLOSED,
  };

  const card: DeckCard<InboxAnyHolder, InboxRow> = {
    kind: FEED_ENTRY.MANAGER_THREAD,
    key: "manager-thread",
    activityAt: 20,
    unread: false,
    due: false,
    thread: {
      agentId: "manager",
      rootId: "root",
      rootSeq: 1,
      latestSeq: 1,
      replyCount: 0,
      managerTitle: "Release manager",
      managerFace: null,
      lastActivityAt: 20,
      doneThrough: null,
      unread: false,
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
        text: "Two asks.",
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
    },
    asks: [
      { holder: HOLDER, item: OPEN_ASK },
      { holder: HOLDER, item: closed },
    ],
    dueAsks: [],
  };

  const put: string[] = [];

  deckCardLater(card, {
    itemLaters: (item) => ({
      held: false,
      at: undefined,
      onLater: () => put.push(item.id),
      onRemove: unasked,
      mark: undefined,
    }),
    messageLaters: unasked,
  })?.onLater(null);

  expect(put).toEqual(["ask"]);
});
