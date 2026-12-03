// manager-chat-thread-summary.test.ts -- a Manager's chat read by its own messages says each row's thread summary from the row itself, the Inbox's answers on its asks beside it, and moves a count in place.

import { INBOX_MESSAGE_AUTHOR, INBOX_REPLY } from "@repo/features/inbox-wire";
import type { ChatThreadAsk } from "@repo/features/manager-chat-ask";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
} from "@repo/features/manager-chat-live";
import { managerChatView } from "@repo/features/manager-chat-view";
import { describe, expect, it } from "vitest";
import { managerChatItems, TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";

const TEAMMATE = { userId: "user-grace", name: "Grace Hopper" } as const;
const ANSWERER = { userId: "user-ada", name: "Ada Lovelace" } as const;

/**
 * How many replied in each of a Chief of Staff's 30 newest threads, newest
 * first, as the panel's case holds them (`manager-open-still.test.ts`).
 */
const CHIEF_THREAD_REPLIES = [
  1, 37, 9, 4, 1, 3, 2, 8, 5, 8, 0, 0, 5, 8, 16, 9, 41, 47, 2, 2, 12, 0, 1, 6, 30, 7, 11, 98, 23,
  22,
] as const;

/** The words a row's thread counts `count` replies in, as the panel says them; none before anyone replied. */
function repliesSaid(count: number): string {
  if (count === 0) return "";

  return count === 1 ? "1 reply" : `${String(count)} replies`;
}

function idOf(seq: number): string {
  return seq.toString(16).padStart(8, "0");
}

/** The Manager's `seq`th message of its chat, top-level, summarizing `count` replies by a teammate where any replied. */
function said(seq: number, count = 0, asked: readonly string[] = []): ManagerChatLiveMessage {
  const message: ManagerChatLiveMessage = {
    id: idOf(seq),
    seq,
    clientKey: `key-${idOf(seq)}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Chief of Staff",
    text: `Step ${String(seq)}.`,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq * 1_000,
    editedAt: null,
  };

  const thread: ManagerChatThreadSummary = {
    count,
    lastAt: seq * 1_000 + 500,
    repliers: [{ kind: MANAGER_CHAT_AUTHOR.PERSON, ...TEAMMATE, firstAt: seq * 1_000 + 100 }],
    asked,
  };

  return count === 0 && asked.length === 0 ? message : { ...message, thread };
}

/** The chat's rows as the app draws them from `messages`, newest first, as its page holds them. */
function rowsOf(
  messages: readonly ManagerChatLiveMessage[],
  asks: readonly ChatThreadAsk<{ readonly id: string; readonly key: string }>[] = [],
) {
  const view = managerChatView(messages, [], { running: undefined });

  return managerChatItems(view, [], {
    writing: false,
    readerId: undefined,
    toggles: { folds: new Map(), calls: new Set(), thoughts: new Map(), liveWork: false },
    now: 500_000,
    pullRequests: [],
    asks,
  }).filter((item) => item.kind === TRANSCRIPT_ITEM.SAID);
}

/** The thread a row offers, by the message it stands on. */
function threadOf(rows: readonly TranscriptItem[], seq: number) {
  const row = rows.find((item) => item.place.message === idOf(seq));

  return row?.kind === TRANSCRIPT_ITEM.SAID ? row.thread : undefined;
}

describe("a Manager's chat read by its own messages", () => {
  it("says each of a Chief of Staff's 30 threads' replies from its own row, with none of the replies held", () => {
    const messages = CHIEF_THREAD_REPLIES.map((count, at) => said(400 - at * 10, count));
    const rows = rowsOf(messages);

    expect(rows).toHaveLength(30);

    CHIEF_THREAD_REPLIES.forEach((count, at) => {
      const thread = threadOf(rows, 400 - at * 10);

      expect(thread?.replies).toBe(count);
      expect(thread?.words).toBe(repliesSaid(count));
      expect(thread?.repliers.map(({ name }) => name)).toEqual(count === 0 ? [] : [TEAMMATE.name]);
    });
  });

  it("counts an answer given in the Inbox to an ask on a reply the row's summary names, its writer's face after the teammate who replied first", () => {
    const reply = "0000aaaa";

    const answer: ChatThreadAsk<{ readonly id: string; readonly key: string }> = {
      item: { id: "item-1", key: reply },
      thread: [
        {
          id: "0b0e0f0a-0000-4000-8000-000000000001",
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          member: ANSWERER,
          text: "Ship it.",
          answers: { ask: "0b0e0f0a-0000-4000-8000-000000000002", reply: INBOX_REPLY.CHOSE },
          createdAt: 300_900,
        },
      ],
      resolves: [],
    };

    const rows = rowsOf([said(300, 3, [reply])], [answer]);
    const thread = threadOf(rows, 300);

    expect(thread?.replies).toBe(4);
    expect(thread?.repliers.map(({ name }) => name)).toEqual([TEAMMATE.name, ANSWERER.name]);
  });

  it("moves a count in place as a reply is written and rewound, every row standing where it stood", () => {
    const messages = CHIEF_THREAD_REPLIES.map((count, at) => said(400 - at * 10, count));
    const before = rowsOf(messages);
    const written = rowsOf(messages.map((each) => (each.seq === 380 ? said(380, 10) : each)));
    const rewound = rowsOf(messages.map((each) => (each.seq === 380 ? said(380, 8) : each)));
    const places = (rows: readonly TranscriptItem[]) => rows.map((row) => row.place);

    expect([threadOf(written, 380)?.words, threadOf(rewound, 380)?.words]).toEqual([
      "10 replies",
      "8 replies",
    ]);
    expect([places(written), places(rewound)]).toEqual([places(before), places(before)]);
  });
});
