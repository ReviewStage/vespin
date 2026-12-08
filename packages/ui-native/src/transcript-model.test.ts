import { INBOX_MESSAGE_AUTHOR, INBOX_REPLY } from "@repo/features/inbox-wire";
import { type ChatThreadAsk, SETTLED_SAID } from "@repo/features/manager-chat-ask";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
} from "@repo/features/manager-chat-live";
import { managerChatView } from "@repo/features/manager-chat-view";
import { describe, expect, it } from "vitest";
import {
  managerChatItems,
  managerThreadItems,
  TRANSCRIPT_ITEM,
  type TranscriptItem,
} from "./transcript-model.js";

const MANAGER_ID = "5ebf7192-3a6c-4d84-8fac-6b7c8d9eafb5";

const TEAMMATE = { userId: "user-grace", name: "Grace Hopper" } as const;
const ANSWERER = { userId: "user-ada", name: "Ada Lovelace" } as const;

const CHIEF_THREAD_REPLIES = [
  1, 37, 9, 4, 1, 3, 2, 8, 5, 8, 0, 0, 5, 8, 16, 9, 41, 47, 2, 2, 12, 0, 1, 6, 30, 7, 11, 98, 23,
  22,
] as const;

function repliesSaid(count: number): string {
  if (count === 0) return "";

  return count === 1 ? "1 reply" : `${String(count)} replies`;
}

function idOf(seq: number): string {
  return seq.toString(16).padStart(8, "0");
}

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

function rowsOf(
  messages: readonly ManagerChatLiveMessage[],
  asks: readonly ChatThreadAsk<{ readonly id: string; readonly key: string }>[] = [],
  threads?: ReturnType<typeof readerThreads> & {
    readonly open?: {
      readonly root: string;
      readonly summary: { count: number; lastAt: number; asked: readonly string[] };
    };
  },
  threadReasons?: ReadonlyMap<string, { readonly words: string; readonly needsReader: boolean }>,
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
    threadReasons,
  }).filter((item) => item.kind === TRANSCRIPT_ITEM.SAID);
}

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

  it("says no words for a thread with no replies yet, even one that asks the reader", () => {
    const reason = { words: "Asked you", needsReader: true };
    const rows = rowsOf([said(300)], [], undefined, new Map([[idOf(300), reason]]));

    expect(threadOf(rows, 300)).toMatchObject({ replies: 0, words: "", reason });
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
    const messages = [
      ...CHIEF_THREAD_REPLIES.map((count, at) => said(400 - at * 10, count)),
      said(50, 38),
    ];

    const counted = (threads: Parameters<typeof rowsOf>[2]) =>
      threadOf(rowsOf(messages, [], threads), 50)?.words;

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

const GREETING = "Hi, I'm your Chief of Staff.";

function headsDrawn(
  newestFirst: readonly ManagerChatLiveMessage[],
  greeting: string | undefined,
): readonly string[] {
  const view = managerChatView(newestFirst, [], { running: undefined });

  const items = managerChatItems(view, [], {
    writing: false,
    readerId: undefined,
    toggles: { folds: new Map(), calls: new Set(), thoughts: new Map(), liveWork: false },
    now: new Date(2026, 11, 6, 12, 0).getTime(),
    pullRequests: [],
    greeting,
  });

  return items.map((item) => {
    if (item.kind === TRANSCRIPT_ITEM.RULE) return item.words;

    if (item.kind !== TRANSCRIPT_ITEM.SAID) return item.kind;

    return item.stamp?.replace(/\s/gu, " ") ?? "joined";
  });
}

describe("a Manager's chat parted by day", () => {
  it("heads the Chief's greeting with its first message's time, joins that message under it, and opens each day with one rule", () => {
    const wednesday = new Date(2026, 11, 2, 11, 34).getTime();
    const sunday = new Date(2026, 11, 6, 9, 31).getTime();

    const drawn = headsDrawn(
      [
        { ...said(3), createdAt: sunday + 60_000 },
        { ...said(2), createdAt: sunday },
        { ...said(1), createdAt: wednesday },
      ],
      GREETING,
    );

    expect(drawn).toEqual(["Wednesday, Dec 2", "11:34 AM", "joined", "Today", "9:31 AM", "joined"]);
  });

  it("opens a new day's first message with its own head and rule, even a minute after the same writer's last", () => {
    const drawn = headsDrawn(
      [
        { ...said(2), createdAt: new Date(2026, 11, 6, 0, 1).getTime() },
        { ...said(1), createdAt: new Date(2026, 11, 5, 23, 58).getTime() },
      ],
      undefined,
    );

    expect(drawn).toEqual(["Yesterday", "11:58 PM", "Today", "12:01 AM"]);
  });

  it("keeps a first message mirrored from Slack under its own head beside the greeting", () => {
    const at = new Date(2026, 11, 6, 9, 31).getTime();

    const drawn = headsDrawn([{ ...said(1), createdAt: at, slackMirrored: true }], GREETING);

    expect(drawn).toEqual(["Today", "9:31 AM", "9:31 AM"]);
  });
});

describe("a member's picture in a Manager's chat", () => {
  it("reserves its box from the size it was kept at", () => {
    const message: ManagerChatLiveMessage = {
      ...said(10),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: TEAMMATE.userId,
      authorName: TEAMMATE.name,
      text: "Here's the screen.",
      attachments: [
        { id: "picture-1", mediaType: "image/png", name: "screen.png", width: 1280, height: 800 },
      ],
    };

    const [row] = rowsOf([message]);
    const pictures = row?.kind === TRANSCRIPT_ITEM.SAID ? row.wordPictures : undefined;

    expect(pictures?.get("screen.png")?.size).toEqual({ width: 1280, height: 800 });
  });
});

describe("a Manager's thread on an ask a member answered in the Inbox", () => {
  it("offers reactions on the answer before it reaches the chat, as on any message", () => {
    const ask = said(300);

    const answer = {
      id: "0b0e0f0a-0000-4000-8000-000000000005",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: ANSWERER,
      text: "Ship it",
      answers: { ask: "0b0e0f0a-0000-4000-8000-000000000006", reply: INBOX_REPLY.APPROVED },
      createdAt: 301_000,
    } as const;

    const items = managerThreadItems(
      managerChatView([ask], [], { running: undefined }),
      ask.id,
      [],
      {
        writing: false,
        readerId: undefined,
        toggles: { folds: new Map(), calls: new Set(), thoughts: new Map(), liveWork: false },
        now: 500_000,
        pullRequests: [],
        asks: [{ item: { id: "item-1", key: ask.id }, thread: [answer], resolves: [] }],
      },
    );

    expect(
      items?.flatMap((item): readonly object[] =>
        item.kind === TRANSCRIPT_ITEM.SAID
          ? [{ words: item.words, reactable: item.reactions !== undefined }]
          : [],
      ),
    ).toEqual([
      { words: "Step 300.", reactable: true },
      { words: "Ship it", reactable: true },
    ]);
  });
});

describe("a Manager's thread on an ask a member resolved", () => {
  it("draws a resolve with no words as the member's own message saying it resolved, with no resolved line beside it", () => {
    const ask = said(300);

    const note = {
      id: "0b0e0f0a-0000-4000-8000-000000000003",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: ANSWERER,
      text: "",
      createdAt: 301_000,
    } as const;

    const resolved: ManagerChatLiveMessage = {
      ...said(301),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: ANSWERER.userId,
      authorName: ANSWERER.name,
      text: "",
      threadRoot: ask.id,
      inboxMessageId: note.id,
    };

    const items = managerThreadItems(
      managerChatView([ask, resolved], [], { running: undefined }),
      ask.id,
      [],
      {
        writing: false,
        readerId: undefined,
        toggles: { folds: new Map(), calls: new Set(), thoughts: new Map(), liveWork: false },
        now: 500_000,
        pullRequests: [],
        asks: [
          {
            item: { id: "item-1", key: ask.id },
            thread: [note],
            resolves: [{ key: ask.id, id: note.id, closer: ANSWERER, note, at: note.createdAt }],
          },
        ],
      },
    );

    expect(
      items?.flatMap((item): readonly object[] =>
        item.kind === TRANSCRIPT_ITEM.SAID
          ? [{ words: item.words, answer: item.answer, settled: item.settled }]
          : item.kind === TRANSCRIPT_ITEM.NOTICE
            ? [{ notice: item.notice }]
            : [],
      ),
    ).toEqual([
      { words: "Step 300.", answer: undefined, settled: undefined },
      { words: "", answer: undefined, settled: SETTLED_SAID.RESOLVED },
    ]);
  });

  it("names a bare resolve whose closer is unknown as someone, not as no one", () => {
    const ask = said(300);

    const items = managerThreadItems(
      managerChatView([ask], [], { running: undefined }),
      ask.id,
      [],
      {
        writing: false,
        readerId: undefined,
        toggles: { folds: new Map(), calls: new Set(), thoughts: new Map(), liveWork: false },
        now: 500_000,
        pullRequests: [],
        asks: [
          {
            item: { id: "item-1", key: ask.id },
            thread: [],
            resolves: [
              {
                key: ask.id,
                id: "0b0e0f0a-0000-4000-8000-000000000004",
                closer: undefined,
                note: undefined,
                at: 301_000,
              },
            ],
          },
        ],
      },
    );

    expect(
      items?.flatMap((item): readonly object[] =>
        item.kind === TRANSCRIPT_ITEM.SAID && item.settled !== undefined
          ? [{ name: item.channel?.name, sender: item.sender }]
          : [],
      ),
    ).toEqual([{ name: "Someone", sender: "Someone" }]);
  });
});
