import { describe, expect, it } from "vitest";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";
import {
  cardThreadOf,
  HELD_GAP,
  heldThreadRead,
  openedEarlierOf,
  THREAD_ASK_SEAT,
  THREAD_LANDING,
  threadAskSeat,
  threadLandingOf,
  threadLineMessage,
} from "./manager-chat-thread-read.js";
import type { ManagerThreadView } from "./manager-threads-live.js";

const MANAGER = "manager-1";

const DANA = "user-dana";

function said(seq: number, fields: Partial<ManagerChatLiveMessage>): ManagerChatLiveMessage {
  return {
    id: `message-${seq}`,
    seq,
    clientKey: `key-${seq}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: "",
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: 1_000 + seq,
    editedAt: null,
    ...fields,
  };
}

const ROOT = said(1, { text: "Cut the release tonight?" });

const REPLY = said(2, {
  authorKind: MANAGER_CHAT_AUTHOR.PERSON,
  authorUserId: DANA,
  authorName: "Dana",
  text: "Yes, after the last fix lands.",
  threadRoot: ROOT.id,
});

const CARD: ManagerThreadView = {
  agentId: MANAGER,
  rootId: ROOT.id,
  rootSeq: ROOT.seq,
  latestSeq: ROOT.seq,
  replyCount: 0,
  managerTitle: null,
  managerFace: null,
  lastActivityAt: ROOT.createdAt,
  unread: false,
  readThrough: null,
  markedUnread: false,
  remindAt: null,
  remindThrough: null,
  root: { ...ROOT, agentId: MANAGER },
  replies: [],
  askedEarlier: [],
};

describe("cardThreadOf", () => {
  it("draws the reader's reply a thread read holds before the card's own read does, from the reads alone", () => {
    const drawn = cardThreadOf(CARD, [ROOT], { messages: [REPLY] });

    expect(drawn.replies.map((reply) => reply.text)).toEqual([REPLY.text]);
  });

  it("draws a Manager's and a teammate's live replies the card's own read does not hold yet, and no note that settles an ask", () => {
    const manager = said(3, { threadRoot: ROOT.id, authorUserId: null });
    const teammate = said(4, { threadRoot: ROOT.id, authorUserId: "user-teammate" });
    const settling = said(5, { threadRoot: ROOT.id, settlesAsk: true });

    const drawn = cardThreadOf(CARD, [settling, teammate, manager, ROOT], undefined);

    expect(drawn.replies.map(({ id }) => id)).toEqual([manager.id, teammate.id]);
  });
});

describe("heldThreadRead", () => {
  const counted = (count: number) => ({
    ...ROOT,
    thread: { count, lastAt: null, repliers: [], asked: [] },
  });

  it("holds a thread from its root in the chat alone, whole only when nobody has replied", () => {
    expect(heldThreadRead(MANAGER, ROOT.id, [counted(4)], undefined)).toEqual({
      messages: [],
      root: counted(4),
      before: HELD_GAP,
    });
    expect(heldThreadRead(MANAGER, ROOT.id, [counted(0)], undefined)?.before).toBeUndefined();
  });

  it("finds the thread of a reply the chat holds, and joins the list's replies to the chat's", () => {
    const later = said(3, { threadRoot: ROOT.id });
    const listed = { ...CARD, replyCount: 1, replies: [{ ...REPLY, agentId: MANAGER }] };
    const held = heldThreadRead(MANAGER, later.id, [later], [listed]);

    expect(held?.root?.id).toBe(ROOT.id);
    expect(held?.messages.map(({ id }) => id)).toEqual([later.id, REPLY.id]);
  });

  it("holds the list's replies newest first, as a thread read does", () => {
    const later = said(3, { threadRoot: ROOT.id });
    const listed = [REPLY, later].map((reply) => ({ ...reply, agentId: MANAGER }));
    const held = heldThreadRead(MANAGER, ROOT.id, undefined, [{ ...CARD, replies: listed }]);

    expect(held?.messages.map(({ id }) => id)).toEqual([later.id, REPLY.id]);
  });

  it("counts no note that settles an ask toward a whole thread", () => {
    const settling = said(5, { threadRoot: ROOT.id, settlesAsk: true });
    const listed = { ...CARD, replyCount: 2, replies: [{ ...REPLY, agentId: MANAGER }] };

    expect(heldThreadRead(MANAGER, ROOT.id, [settling], [listed])?.before).toBe(HELD_GAP);
  });

  it("holds a thread whole beside a withdraw note its root counts, and short beside an answer its root leaves out", () => {
    const withdrawn = said(5, { threadRoot: ROOT.id, settlesAsk: true });
    const answer = { ...withdrawn, authorKind: MANAGER_CHAT_AUTHOR.PERSON };

    const beside = (settling: ManagerChatLiveMessage) =>
      heldThreadRead(MANAGER, ROOT.id, [settling, REPLY, counted(2)], undefined);

    expect(beside(withdrawn)?.before).toBeUndefined();
    expect(beside(withdrawn)?.messages).toEqual([REPLY]);
    expect(beside(answer)?.before).toBe(HELD_GAP);
  });

  it("holds nothing of a thread neither read names, or of another Manager's", () => {
    expect(heldThreadRead("manager-2", ROOT.id, [], [CARD])).toBeUndefined();
  });
});

describe("threadAskSeat", () => {
  const asked = said(3, { threadRoot: ROOT.id });
  const later = said(4, { threadRoot: ROOT.id });

  const opening = {
    askedAt: asked.createdAt,
    drawn: false,
    read: undefined,
    failed: false,
    seeking: false,
  };

  it("holds an opening thread's ask out of the composer until its message is read", () => {
    expect(threadAskSeat(opening)).toBe(THREAD_ASK_SEAT.READING);

    expect(threadAskSeat({ ...opening, read: { root: ROOT, messages: [REPLY] } })).toBe(
      THREAD_ASK_SEAT.READING,
    );

    expect(
      threadAskSeat({ ...opening, drawn: true, read: { root: ROOT, messages: [asked, REPLY] } }),
    ).toBe(THREAD_ASK_SEAT.THREAD);
  });

  it("docks an ask the thread cannot draw, once it failed or read past it into a gap", () => {
    const past = { ...opening, read: { root: ROOT, messages: [later], before: later.seq } };

    expect(threadAskSeat({ ...opening, failed: true })).toBe(THREAD_ASK_SEAT.COMPOSER);
    expect(threadAskSeat(past)).toBe(THREAD_ASK_SEAT.COMPOSER);
    expect(threadAskSeat({ ...past, seeking: true })).toBe(THREAD_ASK_SEAT.READING);
  });
});

describe("threadLineMessage", () => {
  it("counts only the reader's own words as theirs, never an agent's when no one is signed in", () => {
    expect(threadLineMessage(REPLY, DANA).own).toBe(true);
    expect(threadLineMessage(ROOT, undefined).own).toBe(false);
  });
});

describe("openedEarlierOf", () => {
  it("opens every held reply of the thread not yet drawn, oldest first, when none is drawn recently", () => {
    const later = said(3, { threadRoot: ROOT.id });
    const elsewhere = said(4, { threadRoot: "message-other" });

    const opened = openedEarlierOf([later, elsewhere, REPLY], CARD, [], []);

    expect(opened.map((each) => [each.id, each.agentId])).toEqual([
      [REPLY.id, MANAGER],
      [later.id, MANAGER],
    ]);
  });
});

describe("threadLandingOf", () => {
  it("reveals a message as soon as it is drawn, before the thread's read lands", () => {
    expect(threadLandingOf(true, undefined)).toEqual({ kind: THREAD_LANDING.REVEAL });
  });

  it("seeks a message in older replies only once the thread's read is live", () => {
    expect(threadLandingOf(false, undefined)).toBeUndefined();
    expect(threadLandingOf(false, { before: 12 })).toEqual({
      kind: THREAD_LANDING.SEEK,
      before: 12,
    });
  });
});
