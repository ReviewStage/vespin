/**
 * manager-chat-ask.test.ts -- a Manager chat thread's log: its asks' answers and Inbox replies laid among its chat messages by when each was written, a reply a chat row mirrors standing as that row alone.
 */

import { describe, expect, it } from "vitest";
import { INBOX_MESSAGE_AUTHOR, type InboxMessage } from "./inbox-wire.js";
import { type ChatThreadLine, chatThreadLines } from "./manager-chat-ask.js";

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
  return lines.map((line) => `${line.kind}:${line.message.id}`);
}

// The root asks; the reader replies on the Inbox thread at the instant the chat's later message lands, then answers before the last.
const FIRST: Chat = { id: ROOT, createdAt: 1_000 };
const SECOND: Chat = { id: LATER, createdAt: 2_000 };
const THIRD: Chat = { id: LAST, createdAt: 4_000 };
const MESSAGES: readonly Chat[] = [FIRST, SECOND, THIRD];

const ASKS = [
  {
    item: { key: ROOT },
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
