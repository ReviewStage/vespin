// transcript-model.test.ts -- a Manager's chat read by its own messages says each row's thread summary from the row itself, the Inbox's answers on its asks beside it, and an older page's row as the reader's live threads count it.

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

const MANAGER_ID = "5ebf7192-3a6c-4d84-8fac-6b7c8d9eafb5";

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

/** An ask on the chat's message `messageId`, answered in the Inbox by a teammate who never replied in the chat. */
function answerOn(messageId: string): ChatThreadAsk<{ readonly id: string; readonly key: string }> {
  return {
    item: { id: "item-1", key: messageId },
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
}

/** The reader's Manager threads read, answered live or kept from a launch, counting the Manager's thread on `seq`th message `count` replies. */
function readerThreads(live: boolean, seq: number, count: number, askedOn: readonly string[] = []) {
  return {
    agentId: MANAGER_ID,
    live,
    threads: [
      {
        agentId: MANAGER_ID,
        rootId: idOf(seq),
        latestSeq: 900,
        replyCount: count,
        lastActivityAt: 800_000,
        replies: [],
        askedEarlier: askedOn.map((id) => ({ id })),
      },
    ],
  };
}

/** The chat's rows as the app draws them from `messages`, newest first, as its page holds them, beside the reader's threads read where handed. */
function rowsOf(
  messages: readonly ManagerChatLiveMessage[],
  asks: readonly ChatThreadAsk<{ readonly id: string; readonly key: string }>[] = [],
  threads?: ReturnType<typeof readerThreads> & {
    readonly open?: {
      readonly root: string;
      readonly summary: { count: number; lastAt: number; asked: readonly string[] };
    };
  },
) {
  const view = managerChatView(messages, [], { running: undefined });

  return managerChatItems(view, [], {
    writing: false,
    readerId: undefined,
    toggles: { folds: new Map(), calls: new Set(), thoughts: new Map(), liveWork: false },
    now: 500_000,
    pullRequests: [],
    asks,
    readerThreads: threads,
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

    const answer = answerOn(reply);

    const rows = rowsOf([said(300, 3, [reply])], [answer]);
    const thread = threadOf(rows, 300);

    expect(thread?.replies).toBe(4);
    expect(thread?.repliers.map(({ name }) => name)).toEqual([TEAMMATE.name, ANSWERER.name]);
  });

  it("counts an older page's row as the reader's live threads do as a reply is written or rewound, or as the thread open beside the chat does, and lets threads a launch kept take none off it", () => {
    // Note that the row past the newest page's 30 stands as its page was read, saying 38.
    const messages = [
      ...CHIEF_THREAD_REPLIES.map((count, at) => said(400 - at * 10, count)),
      said(50, 38),
    ];

    const counted = (threads: Parameters<typeof rowsOf>[2]) =>
      threadOf(rowsOf(messages, [], threads), 50)?.words;

    // Note that the thread standing open in an iPad's inspector beside the chat counts it as its own read summarizes its root.
    const open = { root: idOf(50), summary: { count: 41, lastAt: 51_000, asked: [] } };

    expect([
      counted(readerThreads(true, 50, 39)),
      counted(readerThreads(true, 50, 36)),
      counted(readerThreads(false, 50, 37)),
      counted({ ...readerThreads(false, 50, 37), open }),
    ]).toEqual(["39 replies", "36 replies", "38 replies", "41 replies"]);
  });

  it("counts the Inbox answer to an ask an older page's row was read before, where the reader's live threads hold the reply it stands on", () => {
    const reply = "0000bbbb";

    const messages = [
      ...CHIEF_THREAD_REPLIES.map((count, at) => said(400 - at * 10, count)),
      said(50, 3),
    ];

    const thread = threadOf(
      rowsOf(messages, [answerOn(reply)], readerThreads(true, 50, 4, [reply])),
      50,
    );

    expect(thread?.replies).toBe(5);
    expect(thread?.repliers.map(({ name }) => name)).toEqual([TEAMMATE.name, ANSWERER.name]);
  });

  it("keeps a newest page's row as the chat's live read says it, whatever the reader's threads count", () => {
    const messages = CHIEF_THREAD_REPLIES.map((count, at) => said(400 - at * 10, count));

    expect(threadOf(rowsOf(messages, [], readerThreads(true, 400, 12)), 400)?.words).toBe(
      "1 reply",
    );
  });
});
