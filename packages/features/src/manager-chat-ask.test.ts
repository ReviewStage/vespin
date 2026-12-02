/**
 * manager-chat-ask.test.ts -- a Manager chat thread's log: its asks' answers and Inbox replies laid among its chat messages by when each was written, a reply a chat row mirrors standing as that row alone, and a resolve without an answer standing as an answer would.
 */

import { describe, expect, it } from "vitest";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";
import {
  askSeededChat,
  type ChatThreadLine,
  chatThreadAsk,
  chatThreadLines,
  chatThreadReplies,
} from "./manager-chat-ask.js";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";

const ROOT = "0a1b2c3d";
const LATER = "1b2c3d4e";
const LAST = "2c3d4e5f";
const TWIN = "3d4e5f6a";

interface Chat {
  readonly id: string;
  readonly createdAt: number;
  readonly inboxMessageId?: string | null;
}

function inbox(id: string, author: InboxMessage["author"], createdAt: number): InboxMessage {
  return { id, author, text: "", createdAt };
}

/** Each line by its kind and the id of its message, so a log reads as one list. */
function lineIds(lines: readonly ChatThreadLine<Chat, { key: string }>[]): readonly string[] {
  return lines.map((line) => `${line.kind}:${"message" in line ? line.message.id : ""}`);
}

// The root asks; the reader replies on the Inbox thread at the instant the chat's later message lands, then answers before the last.
const FIRST: Chat = { id: ROOT, createdAt: 1_000 };
const SECOND: Chat = { id: LATER, createdAt: 2_000 };
const THIRD: Chat = { id: LAST, createdAt: 4_000 };
const MESSAGES: readonly Chat[] = [FIRST, SECOND, THIRD];

const ASKS = [
  {
    item: { key: ROOT },
    resolves: [],
    thread: [
      inbox("ask-copy", INBOX_MESSAGE_AUTHOR.AGENT, 1_000),
      inbox("answer", INBOX_MESSAGE_AUTHOR.MEMBER, 3_000),
      inbox("reply", INBOX_MESSAGE_AUTHOR.MEMBER, 2_000),
    ],
  },
];

/** The reader's Inbox reply mirrored by a chat row of the thread. */
const MIRROR: Chat = { id: TWIN, createdAt: 2_000, inboxMessageId: "reply" };

describe("chatThreadLines", () => {
  it.each([
    {
      case: "lays an answer and an Inbox reply by when each was written, after the chat message of the same instant",
      messages: MESSAGES,
      held: undefined,
      lines: ["chat:0a1b2c3d", "chat:1b2c3d4e", "inbox:reply", "inbox:answer", "chat:2c3d4e5f"],
    },
    {
      case: "draws an Inbox reply a chat row mirrors as that row alone",
      messages: [FIRST, SECOND, MIRROR, THIRD],
      held: undefined,
      lines: ["chat:0a1b2c3d", "chat:1b2c3d4e", "chat:3d4e5f6a", "inbox:answer", "chat:2c3d4e5f"],
    },
    {
      case: "draws no Inbox copy of a reply whose chat row the reader holds but the log folds away",
      messages: MESSAGES,
      held: [...MESSAGES, MIRROR],
      lines: ["chat:0a1b2c3d", "chat:1b2c3d4e", "inbox:answer", "chat:2c3d4e5f"],
    },
  ])("$case", ({ messages, held, lines }) => {
    expect(lineIds(chatThreadLines(messages, ASKS, held))).toEqual(lines);
  });
});

describe("chatThreadReplies", () => {
  it("counts a member's resolve of the thread's ask without an answer as a reply, under their face, when they resolved it", () => {
    const DEAN = { userId: "user-dean", name: "Dean" };

    // The root asks; Dean resolves it from its ×, writing nothing, so the item closes under his name and the ask stands withdrawn by him.
    const item: InboxItem = {
      id: "item-1",
      agentId: "agent-manager",
      key: ROOT,
      revision: 2,
      version: INBOX_WIRE_VERSION,
      title: "Ship it?",
      needsReply: true,
      status: INBOX_STATUS.CLOSED,
      closedBy: DEAN,
      postedAt: 1_000,
      settledAt: 3_000,
      updatedAt: 3_000,
    };

    const thread: readonly InboxMessage[] = [
      {
        id: "ask-copy",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Ship it?",
        createdAt: 1_000,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Yes" }, { label: "No" }],
          status: INBOX_ASK_STATUS.WITHDRAWN,
          withdrawnAt: 3_000,
          withdrawnBy: DEAN.userId,
        },
      },
    ];

    const replies = chatThreadReplies([], [chatThreadAsk(item, thread)]);

    expect(replies).toEqual({
      count: 1,
      lastAt: 3_000,
      repliers: [{ kind: MANAGER_CHAT_AUTHOR.PERSON, userId: DEAN.userId, name: DEAN.name }],
    });
  });
});

describe("askSeededChat", () => {
  /** A Manager's chat message as its read lands it, by its id, its place, and the root of the thread it stands in. */
  const chatMessage = (
    id: string,
    seq: number,
    threadRoot: string | null,
  ): ManagerChatLiveMessage => ({
    id,
    seq,
    clientKey: "",
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release",
    text: id,
    attachments: [],
    threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq,
    editedAt: null,
  });

  const digest = {
    tail: [{ ...inbox("ask-copy", INBOX_MESSAGE_AUTHOR.AGENT, 5_000), text: "Ship it?" }],
    openAsks: [],
    allMember: false,
    withdrawn: false,
  };

  // Note that the regression this catches is a push for an ask newer than the chat the phone kept landing on its chat's thread with nothing to draw until the chat answers.
  it("lays an ask the chat doesn't hold yet from its Inbox row, in the thread the chat holds its root of, and leaves a chat that holds it", () => {
    const kept = { messages: [chatMessage(ROOT, 7, null)] };
    const seeded = askSeededChat(kept, ROOT, { id: LATER, digest, authorName: "Release" });

    expect(seeded.root).toBe(ROOT);
    expect(
      seeded.page.messages.map(({ id, text, threadRoot, createdAt }) => ({
        id,
        text,
        threadRoot,
        createdAt,
      })),
    ).toEqual([
      { id: LATER, text: "Ship it?", threadRoot: ROOT, createdAt: 5_000 },
      { id: ROOT, text: ROOT, threadRoot: null, createdAt: 7 },
    ]);
    expect(askSeededChat({ messages: [] }, LATER, { id: LATER, digest, authorName: "" }).root).toBe(
      LATER,
    );
    expect(askSeededChat(seeded.page, ROOT, { id: LATER, digest, authorName: "" }).page).toBe(
      seeded.page,
    );
  });
});
