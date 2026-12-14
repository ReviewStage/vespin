import { describe, expect, it } from "vitest";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";
import { cardThreadOf, threadRootOf } from "./manager-chat-thread-read.js";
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
    const drawn = cardThreadOf(CARD, [ROOT], { messages: [REPLY] }, DANA);

    expect(drawn.replies.map((reply) => reply.text)).toEqual([REPLY.text]);
  });
});

describe("threadRootOf", () => {
  it("resolves a reply's canonical root from askedEarlier as well as recent replies", () => {
    const earlier = said(3, { text: "Earlier ask in thread", threadRoot: ROOT.id });

    const card: ManagerThreadView = {
      ...CARD,
      replies: [{ ...REPLY, agentId: MANAGER }],
      askedEarlier: [{ ...earlier, agentId: MANAGER }],
    };

    expect(threadRootOf([card], MANAGER, REPLY.id)).toBe(ROOT.id);
    expect(threadRootOf([card], MANAGER, earlier.id)).toBe(ROOT.id);
  });
});
