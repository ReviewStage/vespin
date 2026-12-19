import { describe, expect, test } from "vitest";
import {
  DECK_DONE,
  DECK_START,
  type DeckCard,
  deckCards,
  deckDone,
  deckHandled,
  deckPassAgain,
  deckPlaceOf,
  deckSendFinishes,
  deckSkipped,
  deckStep,
  deckTrailBack,
  deckTrailCard,
  deckTrailed,
  deckTrailForward,
  deckTrailStart,
  deckUnhandled,
  deckView,
  EMPTY_INBOX_DECK,
  type InboxDeck,
} from "./inbox-deck-model.js";
import { type InboxRow, inboxRowOf } from "./inbox-digest.js";
import { FEED_ENTRY, inboxFeedEntries } from "./inbox-feed-model.js";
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

describe("a reply sent on a card", () => {
  function chatAsk(key: string): InboxRow {
    return { ...item(key, [asked(`${key}-m`, 10)]), key, agentId: "manager" };
  }

  function asking(keys: readonly string[]): ManagerThreadView {
    const thread = managerThread(false);

    return {
      ...thread,
      replies: keys.map((id, at) => ({ ...thread.root, id, seq: at + 2, threadRoot: "root" })),
    };
  }

  test("finishes a card whose only open ask it answered", () => {
    const card = shown(EMPTY_INBOX_DECK, cardsOf([chatAsk("0000000a")], [asking(["0000000a"])]))
      .view.current;

    expect(card === undefined ? undefined : deckSendFinishes(card, "0000000a")).toBe(true);
  });

  test("leaves a card up while another of its asks is still open", () => {
    const keys = ["0000000a", "0000000b"];
    const card = shown(EMPTY_INBOX_DECK, cardsOf(keys.map(chatAsk), [asking(keys)])).view.current;

    expect(card?.kind).toBe(FEED_ENTRY.MANAGER_THREAD);
    expect(card === undefined ? undefined : deckSendFinishes(card, "0000000a")).toBe(false);
    expect(card === undefined ? undefined : deckSendFinishes(card, undefined)).toBe(false);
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

test("a Manager card the reader answers stays on show until they move on, and comes back only when something new lands", () => {
  const chatId = "a1b2c3d4";
  const quiet = managerThread(true);
  const thread = { ...quiet, rootId: chatId, root: { ...quiet.root, id: chatId } };

  const askOf = (said: readonly InboxMessage[], status: InboxStatus) =>
    inboxRowOf({
      ...item("ask", said, { status, unread: false }),
      agentId: thread.agentId,
      key: chatId,
      thread: said,
    });

  const answer: InboxMessage = {
    id: "m-answer",
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    member: { userId: READER, name: "Dana Reyes" },
    text: "Approve to merge.",
    createdAt: 30,
  };

  const settledAsk = {
    ...asked("m-ask", 10),
    ask: { type: INBOX_ASK.DO, steps: ["Approve."], status: INBOX_ASK_STATUS.ANSWERED },
  };

  const other = item("other", [asked("o1", 5)]);
  const asking = cardsOf([askOf([asked("m-ask", 10)], INBOX_STATUS.OPEN), other], [thread]);
  const first = deckView(EMPTY_INBOX_DECK, asking, DECK_START, NOW);
  const onThread = deckPlaceOf(first.remaining, 1) ?? DECK_START;

  expect(onThread.key).toBe("1");

  const answered = cardsOf([askOf([settledAsk, answer], INBOX_STATUS.ANSWERED), other], [thread]);
  const held = deckView(first.deck, answered, onThread, NOW, onThread.key);

  expect(held.current?.key, "the answered card stays on show").toBe("1");

  const card = held.current;

  if (card === undefined) throw new Error("the answered card left the deck");
  const skipped = deckView(deckSkipped(held.deck, card), answered, held.place, NOW, held.place.key);
  const after = deckView(skipped.deck, answered, skipped.place, NOW, skipped.place.key);

  expect(
    after.remaining.map((each) => each.key),
    "it leaves once moved past",
  ).toEqual(["other"]);
  expect(shown(EMPTY_INBOX_DECK, answered).keys, "it stays gone from a fresh deck").toEqual([
    "other",
  ]);

  const reply = {
    ...thread.root,
    id: "b2c3d4e5",
    seq: 2,
    clientKey: "b2c3d4e5",
    threadRoot: chatId,
    text: "Merged.",
    createdAt: 40,
  };

  const landed = cardsOf(
    [askOf([settledAsk, answer], INBOX_STATUS.ANSWERED), other],
    [{ ...thread, latestSeq: 2, replyCount: 1, lastActivityAt: 40, replies: [reply] }],
  );

  expect(
    deckView(after.deck, landed, after.place, NOW, after.place.key).remaining.map(
      (each) => each.key,
    ),
    "a reply landing after the answer brings it back",
  ).toEqual(["other", "1"]);
});

test("a card read on its own leaves once let go, though put off or done before, and comes back on a new reply", () => {
  const read = item("read", [said("r1", 10)], { status: INBOX_STATUS.ANSWERED, unread: true });
  const first = deckView(EMPTY_INBOX_DECK, cardsOf([read]), DECK_START, NOW, "read");
  const card = first.current;

  if (card === undefined) throw new Error("the read card was not admitted");
  const done = deckHandled(first.deck, card);
  const quiet = item("read", [said("r1", 10)], { status: INBOX_STATUS.ANSWERED, unread: false });

  expect(deckView(done, cardsOf([quiet]), first.place, NOW).remaining).toEqual([]);

  const replied = item("read", [said("r1", 10), said("r2", 40)], {
    status: INBOX_STATUS.ANSWERED,
    unread: true,
  });

  expect(
    deckView(done, cardsOf([replied]), first.place, NOW).remaining.map((each) => each.key),
    "a reply after Done brings it back",
  ).toEqual(["read"]);

  const putOff = item("read", [said("r1", 10)], {
    status: INBOX_STATUS.ANSWERED,
    unread: false,
    remindAt: NOW + 60_000,
  });

  expect(
    deckView(first.deck, cardsOf([putOff]), first.place, NOW).pass.done,
    "a card put off is not counted done",
  ).toBe(0);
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

describe("an ask its agent withdrew", () => {
  function withdrawn(id: string, thread: readonly InboxMessage[], settledAt: number): InboxRow {
    const row = item(id, thread, { status: INBOX_STATUS.CLOSED, unread: true });

    return inboxRowOf({
      ...row,
      thread,
      closedReason: "Overtaken on main.",
      settledAt,
    });
  }

  const ask: InboxMessage = {
    ...said("a1", 10),
    ask: { type: INBOX_ASK.DO, steps: ["Approve."], status: INBOX_ASK_STATUS.WITHDRAWN },
  };

  const note = said("n1", 30);

  test("stays out of the deck and the unread count once withdrawn, though stored unread", () => {
    const cards = cardsOf([withdrawn("stuck", [ask, note], 30)]);

    expect(cards.map((card) => card.unread)).toEqual([false]);
    expect(shown(EMPTY_INBOX_DECK, cards).keys).toEqual([]);
  });

  test("comes back when something is written after the withdrawal", () => {
    const cards = cardsOf([withdrawn("replied", [ask, note, said("r1", 40)], 30)]);

    expect(shown(EMPTY_INBOX_DECK, cards).keys).toEqual(["replied"]);
  });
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
});

describe("the card trail", () => {
  const rows = ["one", "two", "three"].map((id, at) => item(id, [asked(`${id}-ask`, at + 10)]));

  function walked(cards: readonly (readonly DeckCard<undefined, InboxRow>[])[]) {
    let deck = EMPTY_INBOX_DECK;
    let place = DECK_START;
    let trail = deckTrailStart<undefined, InboxRow>();

    for (const held of cards) {
      const view = deckView(deck, held, place, NOW);
      deck = view.deck;
      place = { key: view.current?.key, index: view.at };
      trail = deckTrailed(trail, view.current);
    }

    return { deck, place, trail, live: deckView(deck, cards.at(-1) ?? [], place, NOW).current };
  }

  function answered(id: string, at: number): InboxRow {
    return item(id, [said(`${id}-ask`, at), said(`${id}-reply`, at + 1)], {
      status: INBOX_STATUS.ANSWERED,
    });
  }

  test("steps back through cards answered, Done, and handed off, showing the answer, and forward to the live card", () => {
    const four = item("four", [asked("four-ask", 13)]);
    const all = [...rows, four];
    const first = deckView(EMPTY_INBOX_DECK, cardsOf(all), DECK_START, NOW);
    const one = first.current;

    if (one === undefined) throw new Error("no card was admitted");
    let trail = deckTrailed(deckTrailStart<undefined, InboxRow>(), one);
    const afterAnswer = cardsOf([answered("one", 10), ...all.slice(1)]);
    const onTwo = deckView(first.deck, afterAnswer, { key: "one", index: 0 }, NOW);
    trail = deckTrailed(trail, onTwo.current);
    const two = onTwo.current;

    if (two === undefined) throw new Error("the deck did not move on");
    const doneDeck = deckHandled(onTwo.deck, two);
    const onThree = deckView(doneDeck, afterAnswer, { key: "two", index: 0 }, NOW);
    trail = deckTrailed(trail, onThree.current);
    const three = onThree.current;

    if (three === undefined) throw new Error("the deck did not move on");
    const handedOff = deckHandled(onThree.deck, three);
    const onFour = deckView(handedOff, afterAnswer, { key: "three", index: 0 }, NOW);
    trail = deckTrailed(trail, onFour.current);

    expect(onFour.current?.key).toBe("four");
    expect(onFour.remaining.map((card) => card.key)).toEqual(["four"]);

    const live = onFour.current?.key;
    const keys: (string | undefined)[] = [];
    let step = deckTrailBack(trail, live);

    while (step !== undefined) {
      trail = step;
      keys.push(deckTrailCard(trail, afterAnswer, live)?.key);
      step = deckTrailBack(trail, live);
    }

    expect(keys).toEqual(["three", "two", "one"]);

    const shownOne = deckTrailCard(trail, afterAnswer, live);

    expect(shownOne?.kind === FEED_ENTRY.TASK_THREAD ? shownOne.item.status : undefined).toBe(
      INBOX_STATUS.ANSWERED,
    );

    const forward: (string | undefined)[] = [];
    let ahead = deckTrailForward(trail, live);

    while (ahead !== undefined) {
      trail = ahead;
      forward.push(deckTrailCard(trail, afterAnswer, live)?.key ?? live);
      ahead = deckTrailForward(trail, live);
    }

    expect(forward).toEqual(["two", "three", "four"]);
  });

  test("a skipped card stays in the queue while it can be stepped back to", () => {
    const cards = cardsOf(rows);
    const first = deckView(EMPTY_INBOX_DECK, cards, DECK_START, NOW);
    let trail = deckTrailed(deckTrailStart<undefined, InboxRow>(), first.current);
    const skipped = deckStep(first.remaining, first.at, 1) ?? DECK_START;
    const onTwo = deckView(first.deck, cards, skipped, NOW);
    trail = deckTrailed(trail, onTwo.current);
    const back = deckTrailBack(trail, onTwo.current?.key);

    expect(back === undefined ? undefined : deckTrailCard(back, cards, "two")?.key).toBe("one");
    expect(onTwo.remaining.map((card) => card.key)).toEqual(["one", "two", "three"]);
  });

  test("has no step back at the first card and no step forward on the live card", () => {
    const { trail, live } = walked([cardsOf(rows)]);

    expect(live?.key).toBe("one");
    expect(deckTrailBack(trail, live?.key)).toBeUndefined();
    expect(deckTrailForward(trail, live?.key)).toBeUndefined();
  });

  test("steps back from Inbox zero to the last card answered", () => {
    const only = item("only", [asked("only-ask", 10)]);
    const { trail, live } = walked([cardsOf([only]), cardsOf([answered("only", 10)])]);

    expect(live).toBeUndefined();
    const back = deckTrailBack(trail, undefined);

    expect(back === undefined ? undefined : deckTrailCard(back, [], undefined)?.key).toBe("only");
    expect(back === undefined ? undefined : deckTrailForward(back, undefined)?.viewing).toBe(
      undefined,
    );
  });

  test("a card that arrives while an earlier card is on show leaves the earlier card on show", () => {
    const cards = cardsOf(rows.slice(0, 2));
    const first = deckView(EMPTY_INBOX_DECK, cards, DECK_START, NOW);
    let trail = deckTrailed(deckTrailStart<undefined, InboxRow>(), first.current);
    const onTwo = deckView(first.deck, cards, deckStep(first.remaining, 0, 1) ?? DECK_START, NOW);
    trail = deckTrailed(trail, onTwo.current);
    trail = deckTrailBack(trail, "two") ?? trail;

    const arrived = cardsOf([...rows.slice(0, 2), item("new", [asked("new-ask", 5)])]);
    const after = deckView(onTwo.deck, arrived, { key: "two", index: 1 }, NOW);
    const still = deckTrailed(trail, after.current);

    expect(after.current?.key).toBe("two");
    expect(still).toBe(trail);
    expect(deckTrailCard(still, arrived, after.current?.key)?.key).toBe("one");
    expect(deckTrailForward(still, after.current?.key)?.viewing).toBeUndefined();
  });
});

describe("a pass through the deck", () => {
  const rows = ["one", "two", "three"].map((id, at) => item(id, [asked(`${id}-ask`, at + 10)]));
  const settledOne = item("one", [said("one-ask", 10)], { status: INBOX_STATUS.ANSWERED });

  function skippedThrough(cards: readonly DeckCard<undefined, InboxRow>[], times: number) {
    let view = deckView(EMPTY_INBOX_DECK, cards, DECK_START, NOW);

    for (let step = 0; step < times && view.current !== undefined; step += 1) {
      view = deckView(deckSkipped(view.deck, view.current), cards, view.place, NOW);
    }

    return view;
  }

  test("ends on the last card instead of wrapping back to the first", () => {
    const view = skippedThrough(cardsOf(rows), 3);

    expect(view.current).toBeUndefined();
    expect(view.pass).toEqual({ done: 0, skipped: 3, ended: true });
    expect(view.remaining.map((card) => card.key)).toEqual(["one", "two", "three"]);
  });

  test("counts cards cleared and cards skipped in the pass", () => {
    const first = deckView(EMPTY_INBOX_DECK, cardsOf(rows), DECK_START, NOW);

    const answeredOne = deckView(
      first.deck,
      cardsOf([settledOne, ...rows.slice(1)]),
      first.place,
      NOW,
    );

    let view = answeredOne;

    while (view.current !== undefined) {
      view = deckView(
        deckSkipped(view.deck, view.current),
        cardsOf([settledOne, ...rows.slice(1)]),
        view.place,
        NOW,
      );
    }

    expect(view.pass).toEqual({ done: 1, skipped: 2, ended: true });
  });

  test("ends when the last card is cleared after the others were skipped", () => {
    const skippedTwo = skippedThrough(cardsOf(rows), 2);

    expect(skippedTwo.current?.key).toBe("three");
    const settledThree = item("three", [said("three-ask", 12)], { status: INBOX_STATUS.ANSWERED });

    const after = deckView(
      skippedTwo.deck,
      cardsOf([...rows.slice(0, 2), settledThree]),
      skippedTwo.place,
      NOW,
    );

    expect(after.current).toBeUndefined();
    expect(after.pass).toEqual({ done: 1, skipped: 2, ended: true });
  });

  test("reviewing the skipped cards starts a fresh pass at the first of them", () => {
    const cards = cardsOf(rows);
    const ended = skippedThrough(cards, 3);
    const again = deckView(deckPassAgain(ended), cards, DECK_START, NOW);

    expect(again.current?.key).toBe("one");
    expect(again.pass).toEqual({ done: 0, skipped: 0, ended: false });
  });

  test("a card put off for later is not counted done", () => {
    const only = item("one", [asked("one-ask", 10)]);
    const first = deckView(EMPTY_INBOX_DECK, cardsOf([only]), DECK_START, NOW);
    const putOff = item("one", [asked("one-ask", 10)], { remindAt: NOW + 60_000 });
    const after = deckView(first.deck, cardsOf([putOff]), first.place, NOW);

    expect(after.remaining).toEqual([]);
    expect(after.pass.done).toBe(0);
  });

  test("a skipped card whose answer is taken back comes back into the pass", () => {
    const ended = skippedThrough(cardsOf(rows), 3);
    const answeredTwo = item("two", [said("two-ask", 11)], { status: INBOX_STATUS.ANSWERED });
    const withTwo = rows.map((row) => (row.id === "two" ? answeredTwo : row));
    const settled = deckView(ended.deck, cardsOf(withTwo), ended.place, NOW);
    const reopened = deckView(settled.deck, cardsOf(rows), settled.place, NOW);

    expect(reopened.current?.key).toBe("two");
    expect(reopened.pass.skipped).toBe(2);
  });

  test("a review pass counts a card cleared in it while an earlier one reopens", () => {
    const answeredOne = rows.map((row) => (row.id === "one" ? settledOne : row));
    let view = deckView(EMPTY_INBOX_DECK, cardsOf(answeredOne), DECK_START, NOW);

    while (view.current !== undefined) {
      view = deckView(deckSkipped(view.deck, view.current), cardsOf(answeredOne), view.place, NOW);
    }

    const again = deckView(deckPassAgain(view), cardsOf(answeredOne), DECK_START, NOW);
    const answeredTwo = item("two", [said("two-ask", 11)], { status: INBOX_STATUS.ANSWERED });
    const swapped = rows.map((row) => (row.id === "two" ? answeredTwo : row));
    const after = deckView(again.deck, cardsOf(swapped), again.place, NOW);

    expect(after.settled).toBe(1);
    expect(after.pass.done).toBe(1);
  });

  test("a card that arrives after the pass ended is shown", () => {
    const ended = skippedThrough(cardsOf(rows), 3);
    const arrived = cardsOf([...rows, item("new", [asked("new-ask", 20)])]);
    const after = deckView(ended.deck, arrived, ended.place, NOW);

    expect(after.current?.key).toBe("new");
    expect(after.pass.ended).toBe(false);
  });

  test("a skipped card that asks again comes back into the pass", () => {
    const ended = skippedThrough(cardsOf(rows), 3);
    const askedAgain = item("two", [asked("two-ask", 11), asked("two-again", 30)]);

    const after = deckView(
      ended.deck,
      cardsOf(rows.map((row) => (row.id === "two" ? askedAgain : row))),
      ended.place,
      NOW,
    );

    expect(after.current?.key).toBe("two");
    expect(after.pass.skipped).toBe(2);
  });

  test("steps back from the end of the pass to the last card seen", () => {
    const cards = cardsOf(rows);
    let trail = deckTrailStart<undefined, InboxRow>();
    let view = deckView(EMPTY_INBOX_DECK, cards, DECK_START, NOW);

    while (view.current !== undefined) {
      trail = deckTrailed(trail, view.current);
      view = deckView(deckSkipped(view.deck, view.current), cards, view.place, NOW);
    }

    trail = deckTrailed(trail, view.current);
    const back = deckTrailBack(trail, undefined);

    expect(back === undefined ? undefined : deckTrailCard(back, cards, undefined)?.key).toBe(
      "three",
    );
  });
});
