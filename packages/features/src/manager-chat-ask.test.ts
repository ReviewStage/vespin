/**
 * manager-chat-ask.test.ts -- a Manager chat thread's log: its asks' answers and Inbox replies laid among its chat messages by when each was written.
 */

import { describe, expect, it } from "vitest";
import { INBOX_MESSAGE_AUTHOR, type InboxMessage } from "./inbox-wire.js";
import { CHAT_THREAD_LINE, type ChatThreadLine, chatThreadLines } from "./manager-chat-ask.js";

const ROOT = "0a1b2c3d";
const LATER = "1b2c3d4e";
const LAST = "2c3d4e5f";

interface Chat {
  readonly id: string;
  readonly createdAt: number;
}

function inbox(id: string, author: InboxMessage["author"], createdAt: number): InboxMessage {
  return { id, author, text: "", createdAt };
}

/** Each line by the id of its message, so a log reads as one list. */
function ids(lines: readonly ChatThreadLine<Chat, { key: string }>[]): readonly string[] {
  return lines.map((line) => line.message.id);
}

describe("chatThreadLines", () => {
  it("lays an answer and a reply sent on the ask's Inbox thread by when they were written, after the chat message of the same instant", () => {
    const messages: Chat[] = [
      { id: ROOT, createdAt: 1_000 },
      { id: LATER, createdAt: 2_000 },
      { id: LAST, createdAt: 4_000 },
    ];

    // The root asks; the reader replies on the Inbox thread at the instant the chat's later message lands, then answers before the last.
    const asks = [
      {
        item: { key: ROOT },
        thread: [
          inbox("ask-copy", INBOX_MESSAGE_AUTHOR.AGENT, 1_000),
          inbox("answer", INBOX_MESSAGE_AUTHOR.MEMBER, 3_000),
          inbox("reply", INBOX_MESSAGE_AUTHOR.MEMBER, 2_000),
        ],
      },
    ];

    const lines = chatThreadLines(messages, asks);

    expect(ids(lines)).toEqual([ROOT, LATER, "reply", "answer", LAST]);
    expect(lines.map((line) => line.kind)).toEqual([
      CHAT_THREAD_LINE.CHAT,
      CHAT_THREAD_LINE.CHAT,
      CHAT_THREAD_LINE.INBOX,
      CHAT_THREAD_LINE.INBOX,
      CHAT_THREAD_LINE.CHAT,
    ]);
  });
});
