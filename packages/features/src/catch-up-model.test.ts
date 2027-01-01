import { describe, expect, it } from "vitest";
import {
  CATCH_UP_BACK,
  CATCH_UP_LEFT,
  CATCH_UP_SEND,
  CATCH_UP_WORDS,
  catchUpAsks,
  catchUpBack,
  catchUpChat,
  catchUpDeck,
  catchUpDelivery,
  catchUpDeliveryWords,
  catchUpDraft,
  catchUpFold,
  catchUpLeave,
  catchUpLines,
  catchUpOpenAsks,
  catchUpPressGate,
  catchUpRun,
  catchUpSend,
  catchUpSlots,
  catchUpTally,
  catchUpUndo,
  managerInboxLine,
} from "./catch-up-model.js";
import { inboxRowOf } from "./inbox-digest.js";
import { EMPTY_INBOX_DRAFT, inboxThreadSend } from "./inbox-draft.js";
import { inboxFeedEntries } from "./inbox-feed-model.js";
import type { InboxKnownAsk } from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_BOUNDS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";
import { CHAT_THREAD_LINE, chatThreadAsk } from "./manager-chat-ask.js";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";
import type { ManagerThreadView } from "./manager-threads-live.js";
import { UNSENT_SEND_KIND, unsentSendsOf } from "./unsent-sends.js";

const READER = "reader-1";

const said = (id: string, createdAt: number, userId?: string): InboxMessage =>
  userId === undefined
    ? { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text: id, createdAt }
    : {
        id,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId, name: userId },
        text: id,
        createdAt,
      };

describe("catchUpFold", () => {
  const thread = [
    said("opened", 10),
    said("mine", 20, READER),
    said("answered", 30),
    said("followed", 40),
  ];

  it("starts the card at the first new message, leaving out the first of the thread", () => {
    expect(catchUpFold({ thread, unread: true, readThrough: 20 }, READER)).toEqual({
      from: "answered",
      newFrom: "answered",
    });
  });

  it("starts a thread nobody has read at its first message", () => {
    const unread = [said("opened", 10), said("followed", 20)];

    expect(catchUpFold({ thread: unread, unread: true }, READER)).toEqual({
      from: "opened",
      newFrom: "opened",
    });
  });

  it("starts a read thread at its newest message", () => {
    expect(catchUpFold({ thread, unread: false, readThrough: 40 }, READER)).toEqual({
      from: "followed",
      newFrom: undefined,
    });
  });

  it("keeps the open ask on the card where it was read before the new messages", () => {
    const asked: InboxMessage = {
      ...said("asked", 25),
      ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
    };

    const held = [said("opened", 10), asked, said("followed", 40)];

    expect(catchUpFold({ thread: held, unread: true, readThrough: 30 }, READER)).toEqual({
      from: "asked",
      newFrom: "followed",
    });
  });

  it("folds nothing already on the card once the thread is read", () => {
    expect(catchUpFold({ thread, unread: false, readThrough: 40 }, READER, "answered").from).toBe(
      "answered",
    );
  });
});

describe("catchUpFold in a Manager's chat thread", () => {
  const AGENT_ID = "manager-1";

  const chatRow = (
    id: string,
    seq: number,
    more: Partial<ManagerChatLiveMessage> = {},
  ): ManagerChatLiveMessage => ({
    id,
    clientKey: `key-${id}`,
    seq,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: id,
    attachments: [],
    threadRoot: id === "root" ? null : "root",
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq * 10,
    editedAt: null,
    ...more,
  });

  const root = chatRow("root", 1);
  const read = chatRow("read", 2);
  const update = chatRow("update", 3);
  const ask = chatRow("ask", 4);

  const listed = (
    replies: readonly ManagerChatLiveMessage[],
    more: Partial<ManagerThreadView> = {},
  ): ManagerThreadView => ({
    agentId: AGENT_ID,
    rootId: "root",
    rootSeq: 1,
    latestSeq: 4,
    replyCount: 3,
    managerTitle: null,
    managerFace: null,
    lastActivityAt: 40,
    unread: true,
    readThrough: 20,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root: { ...root, agentId: AGENT_ID },
    replies: replies.map((reply) => ({ ...reply, agentId: AGENT_ID })),
    askedEarlier: [],
    ...more,
  });

  const asked: InboxMessage = {
    ...said("asked", 41),
    ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
  };

  const item = { key: "ask", chatThread: "root", thread: [asked], unread: true };

  it("starts at the thread's first new message, above the ask", () => {
    const chat = catchUpChat(item, listed([read, update, ask]), {
      root,
      messages: [ask, update, read],
    });

    expect(chat?.messages.map(({ id }) => id)).toEqual(["root", "read", "update"]);
    expect(chat).toMatchObject({ gap: false, missing: 0 });

    expect(catchUpFold(item, READER, undefined, chat)).toEqual({
      from: "update",
      newFrom: "update",
    });
  });

  it("counts the messages not read yet", () => {
    expect(catchUpChat(item, listed([ask]), undefined)).toMatchObject({ gap: true, missing: 2 });

    expect(
      catchUpChat(item, undefined, { root, messages: [ask, update], before: 3 }),
    ).toMatchObject({ gap: true, missing: undefined });
  });

  it("draws an answer once where the chat holds its twin", () => {
    const answered = { ...item, thread: [asked, said("mine", 50, READER)] };
    const twin = chatRow("twin", 5, { inboxMessageId: "mine", authorUserId: READER });
    const chat = catchUpChat(answered, undefined, { root, messages: [twin, ask] });

    expect(chat?.messages.map(({ id }) => id)).toEqual(["root"]);
  });

  it("draws what members answered to the thread's earlier asks, in the order it was said", () => {
    const person = { authorKind: MANAGER_CHAT_AUTHOR.PERSON, settlesAsk: true };

    const mine = chatRow("mine", 3, {
      ...person,
      authorUserId: READER,
      inboxMessageId: "mine-inbox",
      answers: { ask: "read", reply: INBOX_REPLY.ANSWERED },
    });

    const teammate = chatRow("teammate", 4, { ...person, authorUserId: "teammate-1" });
    const wordless = chatRow("wordless", 5, { ...person, authorUserId: READER, text: "" });
    const withdrew = chatRow("withdrew", 6, { settlesAsk: true });
    const reply = chatRow("reply", 7);
    const next = chatRow("ask", 8);

    const messages = [next, reply, withdrew, wordless, teammate, mine, read];

    const chat = catchUpChat(item, listed([read, reply, next]), { root, messages });

    expect(chat?.messages.map(({ id }) => id)).toEqual([
      "root",
      "read",
      "mine",
      "teammate",
      "withdrew",
      "reply",
    ]);

    expect(
      catchUpChat(item, listed([read, next]), { root, messages: [next, mine, read], before: 2 }),
    ).toMatchObject({ gap: true, missing: 1 });
  });

  it("lays out how the thread's earlier asks ended as the thread does", () => {
    const earlier = (
      key: string,
      at: number,
      ended: Partial<InboxItem>,
      status: InboxKnownAsk["status"],
    ) => {
      const thread: InboxMessage[] = [
        {
          ...said(`${key}-asked`, at),
          ask: { type: INBOX_ASK.DECIDE, options: [{ label: "Yes" }], status },
        },
      ];

      const row: InboxItem = {
        id: `${key}-item`,
        agentId: AGENT_ID,
        key,
        revision: 1,
        version: 1,
        title: key,
        needsReply: true,
        status: INBOX_STATUS.CLOSED,
        postedAt: at,
        updatedAt: at,
        ...ended,
      };

      return chatThreadAsk(row, thread);
    };

    const own = { id: "asked", at: 40 };

    const lines = catchUpLines(
      "aaaaaaa4",
      [chatRow("aaaaaaa1", 1), chatRow("aaaaaaa2", 2), chatRow("aaaaaaa3", 3)],
      [own],
      [
        earlier(
          "aaaaaaa2",
          20,
          { closedBy: { userId: READER, name: READER }, settledAt: 25 },
          INBOX_ASK_STATUS.WITHDRAWN,
        ),
        earlier(
          "aaaaaaa3",
          30,
          {
            settledAt: 41,
            closedReason: "Asked again later in this thread.",
            replacedBy: { id: "item", key: "aaaaaaa4", title: "ask" },
          },
          INBOX_ASK_STATUS.REPLACED,
        ),
      ],
    );

    expect(
      lines.map((line) => (line.kind === CHAT_THREAD_LINE.CHAT ? line.message.id : line.kind)),
    ).toEqual([
      "aaaaaaa1",
      "aaaaaaa2",
      CHAT_THREAD_LINE.RESOLVED,
      "aaaaaaa3",
      CHAT_THREAD_LINE.QUIET,
      "aaaaaaa4",
    ]);
    expect(lines.at(-1)).toMatchObject({ message: { own } });
  });

  it("leaves an ask read before a later message above the New line", () => {
    const later = chatRow("later", 5);
    const seen = { ...item, unread: false };

    const chat = catchUpChat(seen, listed([update, ask, later], { readThrough: 40 }), {
      root,
      messages: [later, ask, update, read],
    });

    expect(catchUpFold(seen, READER, undefined, chat)).toEqual({ from: "asked", newFrom: "later" });
  });

  it("reads no thread for an ask posted outside a chat", () => {
    expect(catchUpChat({ key: "ask", thread: [asked] }, undefined, undefined)).toBeUndefined();
  });
});

describe("catchUpDraft", () => {
  const decide = (multiple: boolean): InboxKnownAsk => ({
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Cut it now" }, { label: "Wait" }, { label: "Ask Ada" }],
    multiple,
    recommended: "Cut it now",
    recommendations: ["Cut it now", "Ask Ada"],
    status: INBOX_ASK_STATUS.OPEN,
  });

  it.each([
    { multiple: false, picked: ["Cut it now"] },
    { multiple: true, picked: ["Cut it now", "Ask Ada"] },
  ])("picks the recommended options of a decide (multiple: $multiple)", ({ multiple, picked }) => {
    expect(catchUpDraft(decide(multiple), EMPTY_INBOX_DRAFT).choices).toEqual(picked);
  });

  it.each([
    { held: "a pick", draft: { ...EMPTY_INBOX_DRAFT, choices: ["Wait"] } },
    { held: "words", draft: { ...EMPTY_INBOX_DRAFT, note: "Hold off until Friday" } },
  ])("leaves a draft that already holds $held", ({ draft }) => {
    expect(catchUpDraft(decide(false), draft)).toBe(draft);
  });

  it("fills a field with its recommended value", () => {
    const ask: InboxKnownAsk = {
      type: INBOX_ASK.ANSWER,
      fields: [
        { type: INBOX_FIELD.SELECT, label: "Region", options: ["us", "eu"], recommended: "eu" },
        { type: INBOX_FIELD.TEXT, label: "Why" },
      ],
      status: INBOX_ASK_STATUS.OPEN,
    };

    expect(catchUpDraft(ask, EMPTY_INBOX_DRAFT).values).toEqual([{ label: "Region", value: "eu" }]);
  });

  it.each([
    { held: "a tick", steps: [1] },
    { held: "every tick cleared", steps: [] },
  ])("ticks every step of an untouched to-do, and leaves one with $held", ({ steps }) => {
    const ask: InboxKnownAsk = {
      type: INBOX_ASK.DO,
      steps: ["Rotate the key", "Restart the worker", "Watch the logs"],
      status: INBOX_ASK_STATUS.OPEN,
    };

    const held = { ...EMPTY_INBOX_DRAFT, steps };

    expect(catchUpDraft(ask, EMPTY_INBOX_DRAFT).steps).toEqual([0, 1, 2]);
    expect(catchUpDraft(ask, held)).toBe(held);
  });
});

describe("catchUpDeck", () => {
  const run = catchUpRun(["first", "second", "third"]);

  it("brings back a skipped ask with Undo, and puts a sent card back on the deck with Previous", () => {
    const skipped = catchUpLeave(run, "first", CATCH_UP_LEFT.SKIPPED);
    const undone = catchUpUndo(skipped);
    const sent = catchUpLeave(undone, "first", CATCH_UP_LEFT.SENT);
    const remaining = new Set(["second", "third"]);

    expect(catchUpBack(skipped, undefined)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "first",
      label: CATCH_UP_WORDS.UNDO,
    });
    expect(catchUpDeck(skipped, undefined)).toMatchObject({ front: "second", skipped: 1 });
    expect(catchUpDeck(undone, undefined)).toMatchObject({ front: "first", remaining: 3 });
    expect(catchUpBack(sent, remaining, remaining)).toEqual({
      kind: CATCH_UP_BACK.PREVIOUS,
      id: "first",
      label: CATCH_UP_WORDS.PREVIOUS,
    });

    const recalled = catchUpUndo(sent, remaining, remaining);
    expect(catchUpDeck(recalled, remaining)).toMatchObject({
      front: "first",
      behind: "second",
      remaining: 3,
      sent: 1,
      skipped: 0,
    });
    expect(catchUpBack(recalled, remaining, remaining)).toBeUndefined();

    const movedPast = catchUpLeave(recalled, "first", CATCH_UP_LEFT.SKIPPED);
    expect(catchUpDeck(movedPast, remaining)).toMatchObject({
      front: "second",
      behind: "third",
      remaining: 2,
      sent: 1,
      skipped: 0,
    });
    expect(catchUpBack(movedPast, remaining, remaining)).toEqual({
      kind: CATCH_UP_BACK.PREVIOUS,
      id: "first",
      label: CATCH_UP_WORDS.PREVIOUS,
    });

    const putOffRecalled = catchUpLeave(recalled, "first", CATCH_UP_LEFT.LATER);
    expect(catchUpDeck(putOffRecalled, remaining)).toMatchObject({
      front: "second",
      behind: "third",
      remaining: 2,
      sent: 1,
      later: 1,
    });
    expect(catchUpBack(putOffRecalled, remaining, remaining)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "first",
      label: CATCH_UP_WORDS.UNDO,
    });

    const undoneLater = catchUpUndo(putOffRecalled, remaining, remaining);
    expect(catchUpDeck(undoneLater, remaining)).toMatchObject({
      front: "first",
      behind: "second",
      remaining: 3,
      sent: 1,
      later: 0,
    });
    expect(catchUpBack(undoneLater, remaining, remaining)).toBeUndefined();
  });

  it("passes over an ask answered elsewhere during the run", () => {
    expect(catchUpDeck(run, new Set(["first", "third"]))).toMatchObject({
      front: "first",
      behind: "third",
      remaining: 2,
    });
  });

  it("places a requested ask at the front of the run", () => {
    expect(catchUpRun(["first", "second", "third"], "third").order).toEqual([
      "third",
      "first",
      "second",
    ]);
    expect(catchUpRun(["first", "second"], "missing").order).toEqual(["first", "second"]);
  });

  it("offers Undo after Later even once the reminder hides the ask from Needs you, and keeps it in front while restoring", () => {
    const putOff = catchUpLeave(run, "first", CATCH_UP_LEFT.LATER);
    const remaining = new Set(["second", "third"]);

    expect(catchUpBack(putOff, remaining)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "first",
      label: CATCH_UP_WORDS.UNDO,
    });
    expect(catchUpDeck(putOff, remaining)).toMatchObject({ front: "second", later: 1 });
    expect(catchUpTally(catchUpDeck(putOff, remaining))).toBe("1 in Later.");

    const undone = catchUpUndo(putOff);

    expect(catchUpDeck(undone, remaining, new Set(["first"]))).toMatchObject({
      front: "first",
      behind: "second",
      remaining: 3,
      later: 0,
    });
  });

  it("drops an ask brought back from Later once its agent withdraws it", () => {
    const NOW = 100;
    const ask = { type: INBOX_ASK.DECIDE, options: [{ label: "Fix it" }, { label: "Wait" }] };

    const putOff: InboxItem = {
      id: "first",
      agentId: "manager-1",
      key: "first",
      revision: 1,
      version: 1,
      title: "first",
      needsReply: true,
      status: INBOX_STATUS.OPEN,
      startedBy: { userId: READER, name: "Dana" },
      thread: [{ ...said("asked", 1), ask: { ...ask, status: INBOX_ASK_STATUS.OPEN } }],
      postedAt: 1,
      updatedAt: 1,
      remindAt: NOW + 1,
    };

    const withdrawn: InboxItem = {
      ...putOff,
      status: INBOX_STATUS.CLOSED,
      closedReason: "Folded into other work.",
      settledAt: 2,
      updatedAt: 3,
      thread: [
        { ...said("asked", 1), ask: { ...ask, status: INBOX_ASK_STATUS.WITHDRAWN } },
        said("reason", 2),
        said("follow-up", 3),
      ],
    };

    const undone = catchUpUndo(catchUpLeave(catchUpRun(["first"]), "first", CATCH_UP_LEFT.LATER));

    const deckOf = (item: InboxItem) => {
      const entries = inboxFeedEntries({
        groups: [{ holder: undefined, items: [inboxRowOf(item)] }],
        threads: [],
        agents: [],
        readerId: READER,
        now: NOW,
      });

      return catchUpDeck(
        undone,
        new Set(catchUpAsks(entries, READER, NOW)),
        new Set(["first"]),
        new Set(catchUpOpenAsks(entries, READER)),
      );
    };

    expect(deckOf(putOff)).toMatchObject({ front: "first", remaining: 1 });
    expect(deckOf(withdrawn)).toMatchObject({ front: undefined, remaining: 0 });
  });

  it("undoes multiple consecutive skips in reverse order until the stack is empty", () => {
    const skippedAll = ["first", "second", "third"].reduce(
      (held, id) => catchUpLeave(held, id, CATCH_UP_LEFT.SKIPPED),
      run,
    );

    expect(catchUpDeck(skippedAll, undefined)).toMatchObject({
      front: undefined,
      remaining: 0,
      skipped: 3,
    });
    expect(catchUpBack(skippedAll, undefined)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "third",
      label: CATCH_UP_WORDS.UNDO,
    });

    const backThird = catchUpUndo(skippedAll);
    expect(catchUpDeck(backThird, undefined)).toMatchObject({
      front: "third",
      behind: undefined,
      remaining: 1,
      skipped: 2,
    });
    expect(catchUpBack(backThird, undefined)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "second",
      label: CATCH_UP_WORDS.UNDO,
    });

    const backSecond = catchUpUndo(backThird);
    expect(catchUpDeck(backSecond, undefined)).toMatchObject({
      front: "second",
      behind: "third",
      remaining: 2,
      skipped: 1,
    });
    expect(catchUpBack(backSecond, undefined)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "first",
      label: CATCH_UP_WORDS.UNDO,
    });

    const backFirst = catchUpUndo(backSecond);
    expect(catchUpDeck(backFirst, undefined)).toMatchObject({
      front: "first",
      behind: "second",
      remaining: 3,
      skipped: 0,
    });
    expect(catchUpBack(backFirst, undefined)).toBeUndefined();
    expect(catchUpUndo(backFirst)).toBe(backFirst);
  });

  it("re-pushes an ask skipped again after undoing, and preserves earlier entries under a Send", () => {
    const skippedTwo = catchUpLeave(
      catchUpLeave(run, "first", CATCH_UP_LEFT.SKIPPED),
      "second",
      CATCH_UP_LEFT.SKIPPED,
    );

    const undoneSecond = catchUpUndo(skippedTwo);
    const skippedSecondAgain = catchUpLeave(undoneSecond, "second", CATCH_UP_LEFT.SKIPPED);

    expect(catchUpBack(skippedSecondAgain, undefined)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "second",
      label: CATCH_UP_WORDS.UNDO,
    });
    expect(catchUpDeck(catchUpUndo(catchUpUndo(skippedSecondAgain)), undefined)).toMatchObject({
      front: "first",
      remaining: 3,
      skipped: 0,
    });

    const sentThird = catchUpLeave(skippedSecondAgain, "third", CATCH_UP_LEFT.SENT);
    expect(catchUpBack(sentThird, undefined)).toEqual({
      kind: CATCH_UP_BACK.PREVIOUS,
      id: "third",
      label: CATCH_UP_WORDS.PREVIOUS,
    });

    const afterPrevious = catchUpUndo(sentThird);
    expect(catchUpDeck(afterPrevious, undefined)).toMatchObject({
      front: "third",
      behind: undefined,
      remaining: 1,
      sent: 1,
      skipped: 2,
    });
    expect(catchUpBack(afterPrevious, undefined)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "second",
      label: CATCH_UP_WORDS.UNDO,
    });
  });

  it("steps through mixed Later, Skip, and Sent history and keeps Previous on All caught up", () => {
    const putOffFirst = catchUpLeave(run, "first", CATCH_UP_LEFT.LATER);
    const sentSecond = catchUpLeave(putOffFirst, "second", CATCH_UP_LEFT.SENT);
    const skippedThird = catchUpLeave(sentSecond, "third", CATCH_UP_LEFT.SKIPPED);

    const stillAsks = new Set(["third"]);
    const stillOpen = new Set(["first", "third"]);

    expect(catchUpBack(skippedThird, stillAsks, stillOpen)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "third",
      label: CATCH_UP_WORDS.UNDO,
    });

    const backThird = catchUpUndo(skippedThird, stillAsks, stillOpen);
    expect(catchUpDeck(backThird, stillAsks)).toMatchObject({
      front: "third",
      remaining: 1,
      sent: 1,
      later: 1,
      skipped: 0,
    });
    expect(catchUpBack(backThird, stillAsks, stillOpen)).toEqual({
      kind: CATCH_UP_BACK.PREVIOUS,
      id: "second",
      label: CATCH_UP_WORDS.PREVIOUS,
    });

    const sentLast = catchUpLeave(backThird, "third", CATCH_UP_LEFT.SENT);
    const emptyAsks = new Set<string>();
    const onlyLaterOpen = new Set(["first"]);

    expect(catchUpDeck(sentLast, emptyAsks)).toMatchObject({
      front: undefined,
      remaining: 0,
      sent: 2,
      later: 1,
    });
    expect(catchUpBack(sentLast, emptyAsks, onlyLaterOpen)).toEqual({
      kind: CATCH_UP_BACK.PREVIOUS,
      id: "third",
      label: CATCH_UP_WORDS.PREVIOUS,
    });

    const poppedThird = catchUpUndo(sentLast, emptyAsks, onlyLaterOpen);
    expect(catchUpDeck(poppedThird, emptyAsks)).toMatchObject({
      front: "third",
      behind: undefined,
      remaining: 1,
      sent: 2,
      later: 1,
    });
    expect(catchUpBack(poppedThird, emptyAsks, onlyLaterOpen)).toEqual({
      kind: CATCH_UP_BACK.PREVIOUS,
      id: "second",
      label: CATCH_UP_WORDS.PREVIOUS,
    });

    const poppedSecond = catchUpUndo(poppedThird, emptyAsks, onlyLaterOpen);
    expect(catchUpDeck(poppedSecond, emptyAsks)).toMatchObject({
      front: "second",
      behind: "third",
      remaining: 2,
      sent: 2,
      later: 1,
    });
    expect(catchUpBack(poppedSecond, emptyAsks, onlyLaterOpen)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "first",
      label: CATCH_UP_WORDS.UNDO,
    });

    const restoredFirst = catchUpUndo(poppedSecond, emptyAsks, onlyLaterOpen);
    expect(catchUpDeck(restoredFirst, emptyAsks, new Set(["first"]))).toMatchObject({
      front: "first",
      behind: "second",
      remaining: 3,
      sent: 2,
      later: 0,
    });
    expect(catchUpBack(restoredFirst, emptyAsks, onlyLaterOpen)).toBeUndefined();
  });

  it("skips over a stacked ask answered elsewhere and restores an earlier Later ask", () => {
    const putOffFirst = catchUpLeave(run, "first", CATCH_UP_LEFT.LATER);
    const skippedSecond = catchUpLeave(putOffFirst, "second", CATCH_UP_LEFT.SKIPPED);
    const skippedThird = catchUpLeave(skippedSecond, "third", CATCH_UP_LEFT.SKIPPED);

    const stillAsks = new Set(["second"]);
    const stillOpen = new Set(["first", "second"]);

    expect(catchUpBack(skippedThird, stillAsks, stillOpen)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "second",
      label: CATCH_UP_WORDS.UNDO,
    });

    const backSecond = catchUpUndo(skippedThird, stillAsks, stillOpen);
    expect(catchUpDeck(backSecond, stillAsks)).toMatchObject({
      front: "second",
      remaining: 1,
      later: 1,
      skipped: 1,
    });
    expect(catchUpBack(backSecond, stillAsks, stillOpen)).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "first",
      label: CATCH_UP_WORDS.UNDO,
    });

    const backFirst = catchUpUndo(backSecond, stillAsks, stillOpen);
    expect(catchUpDeck(backFirst, stillAsks, new Set(["first"]))).toMatchObject({
      front: "first",
      behind: "second",
      remaining: 2,
      later: 0,
    });
    expect(catchUpBack(backFirst, stillAsks, stillOpen)).toBeUndefined();

    const answeredLater = catchUpLeave(
      catchUpLeave(run, "first", CATCH_UP_LEFT.SKIPPED),
      "second",
      CATCH_UP_LEFT.LATER,
    );

    expect(catchUpBack(answeredLater, new Set(["first"]), new Set(["first"]))).toEqual({
      kind: CATCH_UP_BACK.UNDO,
      id: "first",
      label: CATCH_UP_WORDS.UNDO,
    });
    expect(
      catchUpDeck(
        catchUpUndo(answeredLater, new Set(["first"]), new Set(["first"])),
        new Set(["first"]),
      ),
    ).toMatchObject({
      front: "first",
      remaining: 1,
      skipped: 0,
      later: 1,
    });
  });
});

describe("catchUpSend", () => {
  const asked = (ask: InboxKnownAsk): readonly InboxMessage[] => [
    { id: "asked", author: INBOX_MESSAGE_AUTHOR.AGENT, text: "asked", createdAt: 10, ask },
  ];

  it("blocks a decide with nothing picked", () => {
    const thread = asked({
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Cut it now" }, { label: "Wait" }],
      status: INBOX_ASK_STATUS.OPEN,
    });

    expect(catchUpSend(thread, EMPTY_INBOX_DRAFT, false).kind).toBe(CATCH_UP_SEND.BLOCKED);
  });

  it("sends a decide with typed words and no pick as an answer in words", () => {
    const thread = asked({
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Cut it now" }, { label: "Wait" }],
      status: INBOX_ASK_STATUS.OPEN,
    });

    expect(
      catchUpSend(thread, { ...EMPTY_INBOX_DRAFT, note: "Wait until Monday" }, false),
    ).toMatchObject({
      kind: CATCH_UP_SEND.SENDS,
      detail: "Answer in words",
      draft: { note: "Wait until Monday" },
    });
  });

  it.each([
    { steps: [0, 1, 2], reply: INBOX_REPLY.DONE, detail: "Done" },
    { steps: [0, 2], reply: INBOX_REPLY.ANSWERED, detail: "Ticked 2 of 3 steps" },
    { steps: [], reply: INBOX_REPLY.NOT_DONE, detail: "Ticked none of 3 steps" },
  ])("sends a to-do with steps $steps ticked as $detail", ({ steps, reply, detail }) => {
    const thread = asked({
      type: INBOX_ASK.DO,
      steps: ["Rotate the key", "Restart the worker", "Watch the logs"],
      status: INBOX_ASK_STATUS.OPEN,
    });

    const sending = catchUpSend(thread, { ...EMPTY_INBOX_DRAFT, steps }, false);

    expect(sending).toMatchObject({ kind: CATCH_UP_SEND.SENDS, detail });
    expect(
      sending.kind === CATCH_UP_SEND.SENDS
        ? inboxThreadSend(thread, sending.draft, true, true)?.answers?.reply
        : undefined,
    ).toBe(reply);
  });

  it("sends a to-do with only its title unticked as Not done", () => {
    const thread = asked({ type: INBOX_ASK.DO, steps: [], status: INBOX_ASK_STATUS.OPEN });

    expect(catchUpSend(thread, EMPTY_INBOX_DRAFT, false)).toMatchObject({
      kind: CATCH_UP_SEND.SENDS,
      detail: "Not done",
    });
  });

  it("blocks an already-answered thread until a reply is written, then sends it", () => {
    const thread = [
      {
        id: "asked",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "asked",
        createdAt: 10,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Cut it now" }, { label: "Wait" }],
          status: INBOX_ASK_STATUS.ANSWERED,
        },
      },
      said("replied", 20, READER),
    ];

    expect(catchUpSend(thread, EMPTY_INBOX_DRAFT, false)).toEqual({
      kind: CATCH_UP_SEND.BLOCKED,
      words: CATCH_UP_WORDS.WRITE_REPLY,
    });
    expect(
      catchUpSend(thread, { ...EMPTY_INBOX_DRAFT, note: "Actually wait" }, false),
    ).toMatchObject({
      kind: CATCH_UP_SEND.SENDS,
      detail: undefined,
      draft: { note: "Actually wait" },
    });
  });

  describe("on a card brought back after it was sent", () => {
    const decide = (status: (typeof INBOX_ASK_STATUS)["OPEN" | "ANSWERED"]) =>
      asked({
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Cut it now" }, { label: "Wait" }],
        status,
      });

    const answered = [...decide(INBOX_ASK_STATUS.ANSWERED), said("replied", 20, READER)];
    const none = new Set<string>();
    const start = catchUpRun(["asked"]);
    const recalled = catchUpUndo(catchUpLeave(start, "asked", CATCH_UP_LEFT.SENT), none, none);

    const throughAgain = (left: (typeof CATCH_UP_LEFT)["LATER" | "SKIPPED"]) =>
      catchUpUndo(catchUpLeave(recalled, "asked", left), none, none);

    it.each([
      { path: "sent", run: recalled },
      { path: "sent, then Later", run: throughAgain(CATCH_UP_LEFT.LATER) },
      { path: "sent, then skipped", run: throughAgain(CATCH_UP_LEFT.SKIPPED) },
    ])("passes with nothing written, or sends a follow-up: $path", ({ run }) => {
      const sentInRun = run.sent.has("asked");

      expect(catchUpDeck(run, none).front).toBe("asked");
      expect(catchUpSend(answered, EMPTY_INBOX_DRAFT, sentInRun)).toEqual({
        kind: CATCH_UP_SEND.ALREADY_SENT,
      });
      expect(
        catchUpSend(answered, { ...EMPTY_INBOX_DRAFT, note: "Actually wait" }, sentInRun),
      ).toMatchObject({ kind: CATCH_UP_SEND.SENDS, draft: { note: "Actually wait" } });
      expect(catchUpDeck(catchUpLeave(run, "asked", CATCH_UP_LEFT.SENT), none)).toMatchObject({
        front: undefined,
        remaining: 0,
        sent: 1,
        skipped: 0,
        later: 0,
      });
    });

    it.each([
      { undone: "skipped", left: CATCH_UP_LEFT.SKIPPED },
      { undone: "Later", left: CATCH_UP_LEFT.LATER },
    ])("sends the answer of a card undone from $undone and never sent", ({ left }) => {
      const open = new Set(["asked"]);
      const run = catchUpUndo(catchUpLeave(start, "asked", left), open, open);

      expect(catchUpDeck(run, open).front).toBe("asked");
      expect(
        catchUpSend(
          decide(INBOX_ASK_STATUS.OPEN),
          { ...EMPTY_INBOX_DRAFT, choices: ["Wait"] },
          run.sent.has("asked"),
        ),
      ).toMatchObject({ kind: CATCH_UP_SEND.SENDS, detail: "Wait" });
    });

    it("still wants an answer to a new ask", () => {
      expect(catchUpSend(decide(INBOX_ASK_STATUS.OPEN), EMPTY_INBOX_DRAFT, true)).toEqual({
        kind: CATCH_UP_SEND.BLOCKED,
        words: CATCH_UP_WORDS.PICK_FIRST,
      });
    });

    it("keeps a follow-up too long to send", () => {
      const note = "a".repeat(INBOX_BOUNDS.MAX_MESSAGE_CHARS + 1);

      expect(catchUpSend(answered, { ...EMPTY_INBOX_DRAFT, note }, true).kind).toBe(
        CATCH_UP_SEND.BLOCKED,
      );
    });
  });
});

describe("catchUpSlots", () => {
  const order = ["first", "second", "third", "fourth", "fifth"];

  const settled = {
    behind: undefined,
    leaving: undefined,
    flying: undefined,
    behindReady: true,
  } as const;

  it("renders only the front slot while behind is deferred", () => {
    expect(
      catchUpSlots(order, { ...settled, front: "first", behind: "second", behindReady: false }),
    ).toEqual(["first"]);
  });

  it("orders behind under front and leaving on top in reverse run order", () => {
    expect(catchUpSlots(order, { ...settled, front: "first", behind: "second" })).toEqual([
      "second",
      "first",
    ]);

    expect(
      catchUpSlots(order, { ...settled, front: "second", behind: "third", leaving: "first" }),
    ).toEqual(["third", "second", "first"]);
  });

  it("holds the next card back until the one that left has flown off", () => {
    const flying = { ...settled, front: "second", behind: "third", leaving: "first" };

    expect(catchUpSlots(order, { ...flying, flying: "first" })).toEqual(["second", "first"]);
    expect(catchUpSlots(order, flying)).toEqual(["third", "second", "first"]);
  });

  it("keeps the last leaving card mounted on all caught up and drops unmounted ids", () => {
    expect(catchUpSlots(order, { ...settled, front: undefined, leaving: "fifth" })).toEqual([
      "fifth",
    ]);

    expect(catchUpSlots(order, { ...settled, front: undefined })).toEqual([]);

    expect(
      catchUpSlots(order, { ...settled, front: "first", behind: "first", leaving: "missing" }),
    ).toEqual(["first"]);
  });
});

describe("catchUpPressGate", () => {
  const deferred = <T>() => {
    let resolve!: (value: T) => void;

    const promise = new Promise<T>((res) => {
      resolve = res;
    });

    return { promise, resolve };
  };

  it("ignores a double-tap while the first commit is pending or flying, then accepts the next card once gone", async () => {
    const gate = catchUpPressGate();
    const firstCommit = deferred<boolean>();
    const committed: string[] = [];
    let refused = 0;

    const first = gate.press(
      "first",
      () => {
        committed.push("first");

        return firstCommit.promise;
      },
      () => {
        refused += 1;
      },
    );

    const duringAwait = await gate.press(
      "first",
      () => {
        committed.push("first-again");

        return Promise.resolve(true);
      },
      () => {
        refused += 1;
      },
    );

    expect(duringAwait).toBe(false);
    expect(committed).toEqual(["first"]);
    expect(refused).toBe(0);

    gate.left("first");
    firstCommit.resolve(true);
    expect(await first).toBe(true);
    expect(gate.busy()).toBe(true);

    const duringFlight = await gate.press(
      "second",
      () => {
        committed.push("second-early");

        return Promise.resolve(true);
      },
      () => {
        refused += 1;
      },
    );

    expect(duringFlight).toBe(false);
    expect(committed).toEqual(["first"]);
    expect(refused).toBe(0);

    gate.gone("first");
    expect(gate.busy()).toBe(false);

    const second = await gate.press(
      "second",
      () => {
        committed.push("second");

        return Promise.resolve(true);
      },
      () => {
        refused += 1;
      },
    );

    expect(second).toBe(true);
    expect(committed).toEqual(["first", "second"]);
    expect(refused).toBe(0);
  });

  it("releases immediately when a blocked card refuses the commit", async () => {
    const gate = catchUpPressGate();
    let refused = 0;

    const blocked = await gate.press(
      "first",
      () => Promise.resolve(false),
      () => {
        refused += 1;
      },
    );

    expect(blocked).toBe(false);
    expect(refused).toBe(1);
    expect(gate.busy()).toBe(false);

    const retry = await gate.press(
      "first",
      () => Promise.resolve(true),
      () => {
        refused += 1;
      },
    );

    expect(retry).toBe(true);
    expect(refused).toBe(1);
  });

  it("blocks button presses while a manual swipe is flying or an undo card is returning", async () => {
    const gate = catchUpPressGate();
    let commits = 0;
    let refused = 0;

    gate.left("first");

    expect(
      await gate.press(
        "second",
        () => {
          commits += 1;

          return Promise.resolve(true);
        },
        () => {
          refused += 1;
        },
      ),
    ).toBe(false);

    gate.gone("first");

    const back = deferred<boolean>();
    gate.returning("first", back.promise);

    expect(
      await gate.press(
        "first",
        () => {
          commits += 1;

          return Promise.resolve(true);
        },
        () => {
          refused += 1;
        },
      ),
    ).toBe(false);

    back.resolve(true);
    await back.promise;
    await Promise.resolve();

    expect(gate.busy()).toBe(false);
    expect(commits).toBe(0);
    expect(refused).toBe(0);
  });

  it("does not stay busy if gone fires before the commit promise resolves", async () => {
    const gate = catchUpPressGate();
    const commit = deferred<boolean>();

    const pending = gate.press(
      "first",
      () => commit.promise,
      () => {},
    );

    gate.left("first");
    gate.gone("first");
    commit.resolve(true);

    expect(await pending).toBe(true);
    expect(gate.busy()).toBe(false);
  });

  it("does not report a refusal when a manual swipe wins the race during a pending press", async () => {
    const gate = catchUpPressGate();
    const commit = deferred<boolean>();
    let refused = 0;

    const pending = gate.press(
      "first",
      () => commit.promise,
      () => {
        refused += 1;
      },
    );

    gate.left("first");
    commit.resolve(false);

    expect(await pending).toBe(false);
    expect(refused).toBe(0);
    expect(gate.busy()).toBe(true);

    gate.gone("first");
    expect(gate.busy()).toBe(false);
  });
});

describe("catchUpDelivery and catchUpTally offline status", () => {
  const ASK_ID = "8b3a2f10-4c5d-4e6f-8a9b-0c1d2e3f4a5b";

  it("counts queued and failed Catch up answers and items sent in this run while ignoring chat sends", () => {
    const summary = unsentSendsOf({
      queued: [
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "q-answer",
          itemId: "item-1",
          taskId: "task-1",
          text: "Ship it",
          answers: { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED, choices: ["Yes"] },
          at: 100,
        },
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "q-reply-in-run",
          itemId: "item-2",
          taskId: "task-2",
          text: "Wait until Monday",
          at: 200,
        },
        {
          kind: UNSENT_SEND_KIND.INBOX_MESSAGE,
          key: "q-other-inbox",
          itemId: "item-other",
          taskId: null,
          text: "Unrelated thread reply",
          at: 300,
        },
        {
          kind: UNSENT_SEND_KIND.CHAT_SEND,
          key: "q-chat",
          agentId: "agent-1",
          text: "Unrelated chat",
          at: 400,
        },
      ],
      undelivered: [
        {
          key: "f-in-run",
          itemId: "item-3",
          taskId: "task-3",
          text: "With photo",
          attachments: [],
          files: 1,
          at: 500,
          why: "No answer came back",
        },
        {
          key: "f-other-inbox",
          itemId: "item-unrelated",
          taskId: null,
          text: "Unrelated failure",
          attachments: [],
          files: 0,
          at: 600,
          why: "No answer came back",
        },
      ],
      refusedWhy: ({ failure }) => failure,
    });

    expect(catchUpDelivery(new Set(["item-1", "item-2", "item-3"]), summary)).toEqual({
      queued: 2,
      failed: 1,
      inRunUnresolved: 3,
    });
  });

  it("does not deduct an earlier run's failed answer from this run's confirmed sends", () => {
    const summary = unsentSendsOf({
      queued: [],
      undelivered: [
        {
          key: "f-earlier-run",
          itemId: "item-earlier",
          taskId: "task-earlier",
          text: "Earlier answer",
          answers: { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED, choices: ["Yes"] },
          attachments: [],
          files: 0,
          at: 100,
          why: "No answer came back",
        },
      ],
      refusedWhy: ({ failure }) => failure,
    });

    const delivery = catchUpDelivery(new Set(["item-current"]), summary);
    expect(delivery).toEqual({ queued: 0, failed: 1, inRunUnresolved: 0 });
    expect(catchUpTally({ sent: 1, skipped: 0, later: 0 }, delivery)).toBe(
      "1 answer sent.\n1 answer couldn't be sent. Check Drafts & sent.",
    );
  });

  it("appends quiet queued and failed status lines to catchUpTally without changing online wording", () => {
    expect(catchUpTally({ sent: 3, skipped: 7, later: 0 })).toBe("3 answers sent, 7 skipped.");
    expect(catchUpTally({ sent: 3, skipped: 7, later: 0 }, { queued: 0, failed: 0 })).toBe(
      "3 answers sent, 7 skipped.",
    );
    expect(catchUpDeliveryWords({ queued: 0, failed: 0 })).toBeUndefined();
    expect(catchUpTally({ sent: 2, skipped: 1, later: 0 }, { queued: 1, failed: 0 })).toBe(
      "1 answer sent, 1 skipped.\n1 answer will send when you're online.",
    );
    expect(catchUpTally({ sent: 3, skipped: 0, later: 0 }, { queued: 3, failed: 0 })).toBe(
      "3 answers will send when you're online.",
    );
    expect(catchUpTally({ sent: 1, skipped: 0, later: 0 }, { queued: 0, failed: 1 })).toBe(
      "1 answer couldn't be sent. Check Drafts & sent.",
    );
    expect(catchUpTally({ sent: 4, skipped: 1, later: 0 }, { queued: 2, failed: 1 })).toBe(
      "1 answer sent, 1 skipped.\n2 answers will send when you're online.\n1 answer couldn't be sent. Check Drafts & sent.",
    );
  });
});

describe("managerInboxLine", () => {
  const MANAGER = "manager-1";
  const NOW = 100;

  const notice = (id: string): InboxItem => ({
    id,
    agentId: MANAGER,
    key: id,
    revision: 1,
    version: 1,
    title: id,
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    startedBy: { userId: READER, name: "Dana" },
    thread: [said(`${id}-said`, 1)],
    postedAt: 1,
    updatedAt: 1,
  });

  const asking = (id: string): InboxItem => ({
    ...notice(id),
    needsReply: true,
    waitsOn: { userId: READER, name: "Dana" },
    thread: [
      {
        ...said(`${id}-asked`, 1),
        ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
      },
    ],
  });

  const lineOf = (items: readonly InboxItem[]) =>
    managerInboxLine(
      inboxFeedEntries({
        groups: [{ holder: undefined, items: items.map(inboxRowOf) }],
        threads: [],
        agents: [],
        readerId: READER,
        now: NOW,
      }),
      MANAGER,
      READER,
      NOW,
    );

  const quiet: readonly InboxItem[] = [
    notice("fyi-1"),
    notice("fyi-2"),
    { ...asking("settled"), status: INBOX_STATUS.CLOSED, settledAt: 2 },
    { ...asking("later"), remindAt: NOW + 1 },
    { ...asking("someone-else"), waitsOn: { userId: "reader-2", name: "Ada" } },
  ];

  it("shows nothing for a Manager whose items none need the reader", () => {
    expect(lineOf(quiet)).toBeUndefined();
  });

  it("counts only the Manager's own asks that wait on the reader", () => {
    const others = { ...asking("other-manager"), agentId: "manager-2" };

    expect(lineOf([...quiet, asking("ask-1"), asking("ask-2"), others])).toEqual({
      words: "Inbox",
      waiting: 2,
    });
  });
});
