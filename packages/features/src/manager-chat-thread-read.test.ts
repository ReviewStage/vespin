import { describe, expect, it } from "vitest";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";
import {
  cardThreadOf,
  openedEarlierOf,
  THREAD_LANDING,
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
