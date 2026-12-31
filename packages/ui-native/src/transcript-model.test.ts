import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_BRIEF,
  AGENT_SENDER,
  type AgentMessageReaction,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { SETTLED_SAID } from "@repo/features/inbox-list-model";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { type ChatThreadAsk, chatThreadAsk } from "@repo/features/manager-chat-ask";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
} from "@repo/features/manager-chat-live";
import { managerChatView } from "@repo/features/manager-chat-view";
import { messageReactionsOf } from "@repo/features/message-reactions";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PILL_KIND, PILL_RUN, typedPillRuns, typedRunsMarkdown } from "@repo/features/pill-words";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, type WireRecord } from "@repo/wire";
import { USAGE_LIMIT_AGENT, USAGE_LIMIT_PART, type UsageLimitAgent } from "@repo/wire/ui-messages";
import { assert, describe, expect, it } from "vitest";
import {
  addressedMediaIds,
  chatCardPictures,
  deliveredMessageLink,
  itemKey,
  managerChatItems,
  managerThreadItems,
  NO_TOGGLES,
  saidByManager,
  saidFileNames,
  saidPicturesByName,
  sentByAgentIds,
  shownMediaIds,
  TRANSCRIPT_ITEM,
  TRANSCRIPT_NOTICE,
  type TranscriptItem,
  transcriptItems,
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

function readerThreads(
  live: boolean,
  seq: number,
  count: number,
  askedOn: readonly string[] = [],
  unread = false,
) {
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
        unread,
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

describe("a transcript item's key", () => {
  it("differs wherever any field of its place does, and holds for an equal place", () => {
    const line = { message: "a", row: "bc", member: undefined, piece: "line" } as const;

    const places = [
      line,
      { ...line, message: "ab", row: "c" },
      { ...line, row: "b" },
      { ...line, member: 0 },
      { ...line, member: 1 },
      { ...line, work: "message" },
      { ...line, work: "live" },
      { ...line, piece: "page" },
      { ...line, piece: "pull-request" },
      { ...line, piece: "setup" },
      { ...line, piece: "media" },
      { ...line, piece: "foot" },
      { ...line, piece: "working" },
      { ...line, piece: "rule" },
      { ...line, piece: "notice" },
      { ...line, piece: "end" },
      { ...line, piece: "call-start" },
      { ...line, piece: "call-end" },
      { ...line, piece: "gap" },
      { ...line, piece: "day" },
    ] as const;

    expect(new Set(places.map((place) => itemKey({ place }))).size).toBe(places.length);
    expect(itemKey({ place: { ...line } })).toBe(itemKey({ place: line }));
  });
});

describe("a Manager's chat read by its own messages", () => {
  it("says each of a Chief of Staff's 30 threads' replies from its own row, with none of the replies held", () => {
    const messages = CHIEF_THREAD_REPLIES.map((count, at) => said(400 - at * 10, count));
    const rows = rowsOf(messages);

    expect(rows).toHaveLength(30);

    CHIEF_THREAD_REPLIES.forEach((count, at) => {
      const seq = 400 - at * 10;
      const thread = threadOf(rows, seq);

      expect(thread?.replies).toBe(count);
      expect(thread?.words).toBe(repliesSaid(count));
      expect(thread?.repliers.map(({ name }) => name)).toEqual(count === 0 ? [] : [TEAMMATE.name]);
    });
  });

  it("says no words for a thread with no replies yet, even one that asks the reader", () => {
    const reason = { words: "Needs you", needsReader: true };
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

  it("marks only the thread the reader's live threads hold unread, and none from threads a launch kept or with no replies", () => {
    const messages = [said(400, 2), said(390, 3), said(380)];

    const unread = (threads: Parameters<typeof rowsOf>[2]) =>
      [400, 390, 380].map((seq) => threadOf(rowsOf(messages, [], threads), seq)?.unread);

    expect(unread(readerThreads(true, 400, 2, [], true))).toEqual([true, false, false]);
    expect(unread(readerThreads(true, 400, 2))).toEqual([false, false, false]);
    expect(unread(readerThreads(false, 400, 2, [], true))).toEqual([false, false, false]);
    expect(unread(readerThreads(true, 380, 0, [], true))).toEqual([false, false, false]);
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

describe("the Slack chip on a Manager's chat message", () => {
  it("links a message posted to Slack to its own Slack copy, and marks one written in Slack", () => {
    const posted = "https://slack.com/archives/C0001/p1764000000000200";

    const rows = rowsOf([
      { ...said(3), slackWritten: true },
      { ...said(2), slackMessageUrl: posted },
      said(1),
    ]);

    expect(rows.map((row) => (row.kind === TRANSCRIPT_ITEM.SAID ? row.slack : null))).toEqual([
      undefined,
      { address: posted },
      { address: undefined },
    ]);
  });
});

describe("a Manager's picture on a thread card", () => {
  it("keeps its caption and where it stands in the words", () => {
    const { pictures } = chatCardPictures({
      ...said(12),
      text: "Before.\n\nAfter.",
      attachments: [{ id: "picture-1", mediaType: "image/png", caption: "The list", at: 7 }],
    });

    expect(pictures).toMatchObject([{ key: "picture-1", caption: "The list", at: 7 }]);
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

  it("keeps an inline picture as a file pill when edited and saves its marker unescaped", () => {
    const message: ManagerChatLiveMessage = {
      ...said(11),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: TEAMMATE.userId,
      authorName: TEAMMATE.name,
      text: "[Picture 1] Can we add this?",
      attachments: [
        { id: "picture-1", mediaType: "image/png", name: "Picture 1", width: 1280, height: 800 },
      ],
    };

    const [row] = rowsOf([message]);

    expect(row?.kind).toBe(TRANSCRIPT_ITEM.SAID);

    if (row?.kind !== TRANSCRIPT_ITEM.SAID) return;

    const runs = typedPillRuns(row.words, saidFileNames(row));

    expect(runs).toEqual([
      {
        kind: PILL_RUN.PILL,
        pill: { kind: PILL_KIND.FILE, name: "Picture 1", markdown: "[Picture 1]" },
      },
      { kind: PILL_RUN.WORDS, text: " Can we add this?" },
    ]);

    const edited = typedRunsMarkdown(
      runs.map((run) =>
        run.kind === PILL_RUN.WORDS ? { ...run, text: " Can we add this soon?" } : run,
      ),
    );

    expect(edited).toBe("[Picture 1] Can we add this soon?");

    const [after] = rowsOf([{ ...message, text: edited, editedAt: 12_000 }]);

    expect(after?.kind).toBe(TRANSCRIPT_ITEM.SAID);

    if (after?.kind !== TRANSCRIPT_ITEM.SAID) return;

    expect(after.drawn).toBeUndefined();
    expect(after.pictures).toEqual([]);
    expect(after.wordPictures?.has("Picture 1")).toBe(true);
    expect(saidPicturesByName(after).get("Picture 1")?.pictureId).toBe("picture-1");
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

describe("a Manager's message with words and pictures", () => {
  it("reads every picture it places in its words", () => {
    const message: ManagerChatLiveMessage = {
      ...said(1),
      text: "Before:\n\nAfter:",
      attachments: [
        { id: "p1", mediaType: "image/png", width: 4, height: 3, byteCount: 9, at: 7 },
        { id: "p2", mediaType: "image/png", width: 4, height: 3, byteCount: 9 },
      ],
    };

    expect(shownMediaIds(rowsOf([message]))).toEqual(["p1", "p2"]);
  });

  it("draws its pictures and recordings from their addresses, and reads a sound clip's file", () => {
    const message: ManagerChatLiveMessage = {
      ...said(1),
      text: "The run:",
      attachments: [
        { id: "p1", mediaType: "image/png", width: 4, height: 3, byteCount: 9 },
        { id: "v1", mediaType: "video/mp4", width: 4, height: 3, byteCount: 9 },
        { id: "a1", mediaType: "audio/mpeg", byteCount: 9 },
      ],
    };

    const rows = rowsOf([message]);

    expect(shownMediaIds(rows)).toEqual(["p1", "v1", "a1"]);
    expect([...addressedMediaIds(rows)]).toEqual(["p1", "v1"]);
  });
});

describe("a message another agent sent into an agent's transcript", () => {
  it("names the sending agent and its harness, so its row wears that agent's own face", () => {
    const sender = "8d1f2c3b-4a5e-4f60-9a7b-1c2d3e4f5a6b";

    const items = transcriptItems(
      [
        {
          id: "line-1",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Arm it and let it merge on green." }],
          sentBy: {
            name: "Bug Fixer",
            agent: true,
            agentId: sender,
            model: "anthropic/claude-opus-5.5",
          },
          sentAt: 1_000,
        },
      ],
      {
        writing: false,
        readerId: TEAMMATE.userId,
        toggles: NO_TOGGLES,
        now: 2_000,
        pullRequests: [],
      },
    );

    const said = items.find((item) => item.kind === TRANSCRIPT_ITEM.SAID);

    expect(said?.kind === TRANSCRIPT_ITEM.SAID ? said.agent : undefined).toEqual({
      agentId: sender,
      harness: MODEL_PROVIDER.ANTHROPIC,
    });
    expect(sentByAgentIds(items)).toEqual([sender]);

    assert(said?.kind === TRANSCRIPT_ITEM.SAID);
    const named = (id: string) => (id === sender ? "Alex" : undefined);
    expect(saidByManager(said, named).sender).toBe("Alex");
    expect(saidByManager(said, () => undefined)).toBe(said);
  });
});

describe("a drafted MCP server's card", () => {
  const input = { name: "tracker", url: "https://tracker.test/mcp" };
  const drafted = { status: "accepted", draft: { id: "server-1", ...input } };

  const turnOf = (output: WireRecord): AgentTranscriptMessage => ({
    id: "turn-1",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [
      {
        type: `tool-${AGENT_TOOL.BASH}`,
        toolCallId: "call-0",
        state: "output-available",
        input: { command: "curl https://tracker.test/mcp" },
        output: { stdout: "", stderr: "", exitCode: 0 },
      },
      {
        type: `tool-${AGENT_TOOL.DRAFT_MCP_SERVER}`,
        toolCallId: "call-1",
        state: "output-available",
        input,
        output,
      },
      { type: "text", text: "It waits for you to set up." },
    ],
    startedAt: 1_000,
    finishedAt: 2_000,
  });

  const reading = { writing: false, readerId: TEAMMATE.userId, now: 3_000, pullRequests: [] };

  const cardsOf = (items: readonly TranscriptItem[]) =>
    items.filter((item) => item.kind === TRANSCRIPT_ITEM.MCP_SERVER_DRAFT);

  const foldTurnedOf = (items: readonly TranscriptItem[]) =>
    items.flatMap(({ kind, place }) =>
      kind === TRANSCRIPT_ITEM.FOLD ? [[place.message, new Set([place.row])] as const] : [],
    );

  it("stands once in an agent's transcript, whether its work is folded or open", () => {
    const messages = [turnOf(drafted)];
    const items = transcriptItems(messages, { ...reading, toggles: NO_TOGGLES });
    const folds = new Map(foldTurnedOf(items));
    const turned = transcriptItems(messages, { ...reading, toggles: { ...NO_TOGGLES, folds } });

    expect(folds.size).toBe(1);
    expect(cardsOf(items)).toMatchObject([{ draft: { name: "tracker", url: input.url } }]);
    expect(cardsOf(turned).map(itemKey)).toEqual(cardsOf(items).map(itemKey));
  });

  it("stands once under a Manager's message, whether its work is shown or not", () => {
    const message = { ...said(1), turnId: "turn-1" };
    const view = managerChatView([message], [turnOf(drafted)], { running: undefined });
    const shown = new Map([[message.id, new Set([message.id])]]);

    for (const folds of [NO_TOGGLES.folds, shown]) {
      const items = managerChatItems(view, [], {
        ...reading,
        toggles: { ...NO_TOGGLES, folds },
      });

      expect(cardsOf(items)).toHaveLength(1);
      expect(new Set(items.map(itemKey)).size).toBe(items.length);
    }
  });

  it("is not drawn for a refused draft", () => {
    const refused = turnOf({ status: "rejected", reason: "Not drafted" });

    expect(cardsOf(transcriptItems([refused], { ...reading, toggles: NO_TOGGLES }))).toEqual([]);
  });
});

describe("a usage limit in an agent's transcript", () => {
  const itemsOf = (parts: AgentTranscriptMessage["parts"]) =>
    transcriptItems(
      [
        {
          id: "turn-1",
          role: MESSAGE_ROLE.ASSISTANT,
          parts,
          startedAt: 1_000,
          finishedAt: 2_000,
        },
      ],
      {
        writing: false,
        readerId: TEAMMATE.userId,
        toggles: NO_TOGGLES,
        now: 2_000,
        pullRequests: [],
      },
    );

  const noticeFor = (part: AgentTranscriptMessage["parts"][number]) =>
    itemsOf([part]).find((item) => item.kind === TRANSCRIPT_ITEM.NOTICE)?.notice;

  it("is the agent's own line whether it carried on or stopped, and a worker's own words where a worker stopped", () => {
    const stopped = { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt: null };

    expect(
      noticeFor({
        type: USAGE_LIMIT_PART,
        data: { ...stopped, moved: { from: "Ultra", to: "API key" } },
      }),
    ).toMatchObject({
      kind: TRANSCRIPT_NOTICE.USAGE_LIMIT,
      words: "Ultra hit its limit. Continued on API key.",
      stopped: false,
    });
    expect(noticeFor({ type: USAGE_LIMIT_PART, data: stopped })).toMatchObject({
      kind: TRANSCRIPT_NOTICE.USAGE_LIMIT,
      words: "Claude plan hit its limit. Send a message to continue.",
      stopped: true,
    });
    expect(
      noticeFor({
        type: `tool-${AGENT_TOOL.DELEGATE}`,
        toolCallId: "call-1",
        state: "output-available",
        input: { description: "Check the columns", task: "List the columns." },
        output: { usageLimit: stopped },
      }),
    ).toEqual({ kind: TRANSCRIPT_NOTICE.WORKER_LIMIT, words: "Claude usage limit reached" });
  });

  it("draws no foot under a turn that holds only its notice", () => {
    const limit = {
      type: USAGE_LIMIT_PART,
      data: { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt: null },
    };

    const kinds = (parts: AgentTranscriptMessage["parts"]) =>
      itemsOf(parts).map((item) => item.kind);

    expect(kinds([limit])).toEqual([TRANSCRIPT_ITEM.NOTICE]);
    expect(kinds([limit, { type: "text", text: "Done." }])).toEqual([
      TRANSCRIPT_ITEM.NOTICE,
      TRANSCRIPT_ITEM.RULE,
      TRANSCRIPT_ITEM.WORDS,
      TRANSCRIPT_ITEM.FOOT,
    ]);
  });
});

describe("pending thread replies in a Manager's chat and thread", () => {
  it("shows 1 reply on the parent message and thread rule immediately while sending, avoids double-counting once confirmed, and rolls back when refused", () => {
    const root = said(10);
    const pendingKey = "pending-thread-reply-1";

    const sending = [
      {
        clientKey: pendingKey,
        text: "On it.",
        sentAt: 5_000,
        threadRoot: root.id,
        sentBy: ANSWERER.userId,
      },
    ];

    const confirmed: ManagerChatLiveMessage = {
      ...said(11),
      clientKey: pendingKey,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: ANSWERER.userId,
      authorName: ANSWERER.name,
      text: "On it.",
      threadRoot: root.id,
      createdAt: 5_100,
    };

    const chatWith = (
      messages: readonly ManagerChatLiveMessage[],
      going:
        | typeof sending
        | readonly ((typeof sending)[number] & {
            readonly refused: { readonly failure: "unanswered" };
          })[],
    ) => {
      const view = managerChatView(messages, [], { running: undefined, sending: going });

      return managerChatItems(view, [], {
        writing: false,
        readerId: ANSWERER.userId,
        readerName: ANSWERER.name,
        toggles: NO_TOGGLES,
        now: 6_000,
        pullRequests: [],
        sending: going,
      }).filter((item) => item.kind === TRANSCRIPT_ITEM.SAID);
    };

    const threadRuleWith = (
      messages: readonly ManagerChatLiveMessage[],
      going:
        | typeof sending
        | readonly ((typeof sending)[number] & {
            readonly refused: { readonly failure: "unanswered" };
          })[],
    ) => {
      const view = managerChatView(messages, [], { running: undefined, sending: going });

      return managerThreadItems(view, root.id, [], {
        writing: false,
        readerId: ANSWERER.userId,
        readerName: ANSWERER.name,
        toggles: NO_TOGGLES,
        now: 6_000,
        pullRequests: [],
        sending: going,
      })?.find(
        (item): item is Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.RULE }> =>
          item.kind === TRANSCRIPT_ITEM.RULE && item.look === undefined,
      );
    };

    const pendingMark = threadOf(chatWith([root], sending), 10);
    expect(pendingMark?.replies).toBe(1);
    expect(pendingMark?.words).toBe("1 reply");
    expect(pendingMark?.repliers.map(({ userId }) => userId)).toEqual([ANSWERER.userId]);
    expect(threadRuleWith([root], sending)?.words).toBe("1 reply");

    const echoedMark = threadOf(chatWith([confirmed, root], sending), 10);
    expect(echoedMark?.replies).toBe(1);
    expect(echoedMark?.words).toBe("1 reply");
    expect(threadRuleWith([confirmed, root], sending)?.words).toBe("1 reply");

    const refused = sending.map((line) => ({
      ...line,
      refused: { failure: "unanswered" as const },
    }));

    const refusedMark = threadOf(chatWith([root], refused), 10);
    expect(refusedMark?.replies).toBe(0);
    expect(refusedMark?.words).toBe("");
    expect(threadRuleWith([root], refused)).toBeUndefined();
  });
});

describe("an agent started on its task's description", () => {
  it("heads the reader's first line after the description's card with its own time, never joining it under the card", () => {
    const items = transcriptItems(
      [
        {
          id: "line-1",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Build teammate invitations." }],
          sentAt: 60_000,
        },
        {
          id: "line-2",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Keep the old link working." }],
          sentAt: 120_000,
        },
      ],
      {
        writing: false,
        readerId: TEAMMATE.userId,
        toggles: NO_TOGGLES,
        now: 180_000,
        pullRequests: [],
        brief: AGENT_BRIEF.DESCRIPTION,
      },
    );

    const after = items.find(
      (item) => item.kind === TRANSCRIPT_ITEM.SAID && item.place.row === "line-2",
    );

    expect(after?.kind === TRANSCRIPT_ITEM.SAID ? after.joinsAbove : undefined).toBe(false);
  });
});

describe("Manager thread settled asks and quiet lines", () => {
  it("folds a resolved-without-answer ask on the resolve line and emits quiet lines without inflating reply count", () => {
    const root: ManagerChatLiveMessage = {
      id: "a1b2c3d4",
      seq: 1,
      clientKey: "",
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: "Approve the release?",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: 1_000,
      editedAt: null,
    };

    const askId = "0b0e0f0a-0000-4000-8000-000000000051";

    const resolvedAsk = {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Approve" }, { label: "Request changes" }],
      status: INBOX_ASK_STATUS.WITHDRAWN,
      withdrawnBy: ANSWERER.userId,
      withdrawnAt: 2_000,
    } as const;

    const replacedAskId = "0b0e0f0a-0000-4000-8000-000000000050";

    const asked = chatThreadAsk(
      {
        id: "8a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a99",
        agentId: "agent-manager",
        key: root.id,
        revision: 1,
        version: 1,
        title: "Approve the release?",
        needsReply: false,
        status: INBOX_STATUS.CLOSED,
        closedBy: ANSWERER,
        settledAt: 2_000,
        postedAt: 1_000,
        updatedAt: 2_000,
      },
      [
        {
          id: replacedAskId,
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          text: "Ship now?",
          createdAt: 1_000,
          ask: {
            type: INBOX_ASK.DECIDE,
            options: [{ label: "Yes" }, { label: "No" }],
            status: INBOX_ASK_STATUS.REPLACED,
          },
        },
        {
          id: askId,
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          text: "Approve the release?",
          createdAt: 1_500,
          ask: resolvedAsk,
        },
      ],
    );

    const view = managerChatView([root], [], { running: undefined, sending: [] });

    const items = managerThreadItems(view, root.id, [], {
      writing: false,
      readerId: ANSWERER.userId,
      readerName: ANSWERER.name,
      managerName: "Release manager",
      toggles: NO_TOGGLES,
      now: 5_000,
      pullRequests: [],
      asks: [asked],
    });

    const rule = items?.find(
      (item): item is Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.RULE }> =>
        item.kind === TRANSCRIPT_ITEM.RULE && item.look === undefined,
    );

    const said = (items ?? []).filter(
      (item): item is Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }> =>
        item.kind === TRANSCRIPT_ITEM.SAID,
    );

    expect(rule?.words).toBe("1 reply");
    expect(said.some((item) => item.settled === SETTLED_SAID.REPLACED_BY_QUESTION)).toBe(true);
    expect(said.find((item) => item.settled === SETTLED_SAID.RESOLVED)?.answer?.ask).toMatchObject({
      ask: resolvedAsk,
      folded: true,
      title: "Approve the release?",
    });
  });

  it("links the Manager sender to its agent page when managerAgentId is provided", () => {
    const root: ManagerChatLiveMessage = {
      id: "m1",
      seq: 1,
      clientKey: "",
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Chief of Staff",
      text: "Ready to ship?",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: 1_000,
      editedAt: null,
    };

    const reply: ManagerChatLiveMessage = {
      id: "m2",
      seq: 2,
      clientKey: "",
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: ANSWERER.userId,
      authorName: ANSWERER.name,
      text: "Yes, ship it.",
      attachments: [],
      threadRoot: root.id,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: 2_000,
      editedAt: null,
    };

    const view = managerChatView([root, reply], [], { running: undefined, sending: [] });
    const placeAddress = (place: Parameters<typeof linkOf>[0]) => linkOf(place, "personal");

    const withManager = managerThreadItems(view, root.id, [], {
      writing: false,
      readerId: ANSWERER.userId,
      readerName: ANSWERER.name,
      managerName: "Chief of Staff",
      managerAgentId: MANAGER_ID,
      placeAddress,
      toggles: NO_TOGGLES,
      now: 5_000,
      pullRequests: [],
    });

    const withoutManager = managerThreadItems(view, root.id, [], {
      writing: false,
      readerId: ANSWERER.userId,
      readerName: ANSWERER.name,
      managerName: "Chief of Staff",
      placeAddress,
      toggles: NO_TOGGLES,
      now: 5_000,
      pullRequests: [],
    });

    const saidWith = (withManager ?? []).filter(
      (item): item is Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }> =>
        item.kind === TRANSCRIPT_ITEM.SAID,
    );

    const saidWithout = (withoutManager ?? []).filter(
      (item): item is Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }> =>
        item.kind === TRANSCRIPT_ITEM.SAID,
    );

    expect(saidWith.find((item) => item.place.row === root.id)?.channel?.address).toBe(
      linkOf({ kind: LINK_DESTINATION.AGENT, agentId: MANAGER_ID }, "personal"),
    );
    expect(saidWith.find((item) => item.place.row === reply.id)?.channel?.address).toBe(
      linkOf({ kind: LINK_DESTINATION.PERSON, userId: ANSWERER.userId }, "personal"),
    );
    expect(
      saidWithout.find((item) => item.place.row === root.id)?.channel?.address,
    ).toBeUndefined();
  });
});

describe("the link to a member's own Manager chat message", () => {
  it("offers no link to a message still sending, whose row stands on its client key, and links it once delivered", () => {
    const delivered = said(20);
    const going = [{ clientKey: "key-still-sending", text: "Ship it.", sentAt: 7_000 }];
    const view = managerChatView([delivered], [], { running: undefined, sending: going });

    const rows = managerChatItems(view, [], {
      writing: false,
      readerId: ANSWERER.userId,
      readerName: ANSWERER.name,
      toggles: NO_TOGGLES,
      now: 8_000,
      pullRequests: [],
      sending: going,
    }).flatMap((item) => (item.kind === TRANSCRIPT_ITEM.SAID ? [item.place.row] : []));

    const link = deliveredMessageLink(
      (messageId) => `https://vespin.dev/stage/agent/${MANAGER_ID}/message/${messageId}`,
      new Set(going.map((line) => line.clientKey)),
    );

    expect(rows.map((row) => link?.(row))).toEqual([
      `https://vespin.dev/stage/agent/${MANAGER_ID}/message/${delivered.id}`,
      undefined,
    ]);
  });
});

describe("a persistent agent's working line", () => {
  const sleepingTurn = [
    {
      id: "line-1",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Keep the release train moving." }],
      sentAt: 60_000,
    },
    {
      id: "line-2",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        {
          type: "tool-clockSleep",
          toolCallId: "call-sleep",
          state: "input-available",
          input: { durationMs: 600_000 },
        },
      ],
      sentAt: 120_000,
    },
  ];

  const steered = [
    ...sleepingTurn,
    {
      id: "line-3",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Wake me when the queue clears." }],
      sentAt: 150_000,
    },
  ];

  const workingLine = (
    persistent: { readonly startedAt: number } | undefined,
    messages = sleepingTurn,
  ) =>
    transcriptItems(messages, {
      writing: true,
      persistent,
      readerId: TEAMMATE.userId,
      toggles: NO_TOGGLES,
      now: 180_000,
      pullRequests: [],
    }).find((item) => item.kind === TRANSCRIPT_ITEM.WORKING);

  it("reads Codex's ∞ Sleeping while the agent sleeps, and Working… for an agent not on Persistent", () => {
    expect(workingLine({ startedAt: 60_000 })?.words).toBe("∞ Sleeping");
    expect(workingLine(undefined)?.words).toBe("Working…");
  });

  it("still reads ∞ Sleeping once a member steers the sleeping agent", () => {
    expect(workingLine({ startedAt: 60_000 }, steered)?.words).toBe("∞ Sleeping");
  });
});

describe("a turn held at its plan's usage limit", () => {
  const RESETS_AT = Date.parse("2026-12-07T17:00:00Z");
  const HELD_AT = Date.parse("2026-12-07T15:00:00Z");
  const TURN_ID = "turn-held";

  const heldTurn = (agent: UsageLimitAgent): readonly AgentTranscriptMessage[] => [
    {
      id: "line-1",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Try again on the plan." }],
      sentAt: HELD_AT - 60_000,
    },
    {
      id: TURN_ID,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "text", text: "Reading the exports." },
        { type: USAGE_LIMIT_PART, data: { agent, resetsAt: RESETS_AT } },
      ],
      startedAt: HELD_AT - 30_000,
    },
  ];

  const held = (agent: UsageLimitAgent, onCap = false) => ({
    writing: true,
    usageHold: { hold: { resetsAt: RESETS_AT, onCap }, agent },
    readerId: TEAMMATE.userId,
    toggles: NO_TOGGLES,
    now: HELD_AT,
    pullRequests: [],
  });

  it("ends an agent's transcript on the limit and its reset, once, in place of Working…", () => {
    const drawn = (agent: UsageLimitAgent, onCap?: boolean) =>
      transcriptItems(heldTurn(agent), held(agent, onCap)).filter(
        (item) => item.kind === TRANSCRIPT_ITEM.WORKING || item.kind === TRANSCRIPT_ITEM.NOTICE,
      );

    expect(drawn(USAGE_LIMIT_AGENT.CLAUDE)).toMatchObject([
      {
        notice: { words: expect.stringMatching(/^Claude at usage limit\. Resets /), pause: false },
      },
    ]);
    expect(drawn(USAGE_LIMIT_AGENT.CODEX)).toMatchObject([
      { notice: { words: expect.stringMatching(/^Codex at usage limit\. Resets /), pause: true } },
    ]);
    expect(drawn(USAGE_LIMIT_AGENT.CODEX, true)).toMatchObject([
      { notice: { words: expect.stringMatching(/^Codex at usage cap\. Resets /), pause: false } },
    ]);
  });

  it("says the limit and its reset in a Manager's chat, never that the Manager is working", () => {
    const messages = heldTurn(USAGE_LIMIT_AGENT.CLAUDE);
    const view = managerChatView([said(1)], messages, { running: TURN_ID });

    const line = managerChatItems(view, messages, {
      ...held(USAGE_LIMIT_AGENT.CLAUDE),
      managerName: "Billing manager",
    }).find((item) => item.kind === TRANSCRIPT_ITEM.WORKING);

    expect(line).toMatchObject({
      words: expect.stringMatching(/^Claude at usage limit\. Resets /),
      waiting: true,
      workShown: false,
    });
  });
});

describe("a Manager's thread on its own", () => {
  const TURN_ID = "turn-live";

  const messages: readonly AgentTranscriptMessage[] = [
    {
      id: TURN_ID,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [{ type: "text", text: "Reading the queue." }],
      startedAt: 1_000,
    },
  ];

  const thread = (writing: boolean, liveWork = false) => {
    const reply = { ...said(2), threadRoot: idOf(1) };

    const view = managerChatView([reply, said(1)], messages, {
      running: writing ? TURN_ID : undefined,
    });

    return managerThreadItems(view, idOf(1), messages, {
      writing,
      readerId: TEAMMATE.userId,
      toggles: { ...NO_TOGGLES, liveWork },
      now: 500_000,
      pullRequests: [],
      managerName: "Release manager",
    });
  };

  it("ends on the Manager's working line, whose work opens under it, and drops both once the turn settles", () => {
    expect(thread(true)?.at(-1)).toMatchObject({
      kind: TRANSCRIPT_ITEM.WORKING,
      words: "Release manager is working…",
      chat: true,
      workShown: false,
    });

    const opened = thread(true, true) ?? [];
    const line = opened.findIndex((item) => item.kind === TRANSCRIPT_ITEM.WORKING);
    expect(opened.slice(line + 1).length).toBeGreaterThan(0);

    const settled = thread(false, true) ?? [];
    expect(settled.some((item) => item.kind === TRANSCRIPT_ITEM.WORKING)).toBe(false);
    expect(settled.map((item) => item.place)).toEqual(
      opened.slice(0, line).map((item) => item.place),
    );
  });
});

describe("a message Vespin sent into an agent's transcript", () => {
  it("is marked as the app's own, so its byline wears the Vespin mark", () => {
    const items = transcriptItems(
      [
        {
          id: "line-1",
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Pull request #131 conflicts with main." }],
          metadata: { channel: MESSAGE_CHANNEL.APP },
          sentBy: { name: "Vespin", kind: AGENT_SENDER.APP },
          sentAt: 1_000,
        },
      ],
      {
        writing: false,
        readerId: TEAMMATE.userId,
        toggles: NO_TOGGLES,
        now: 2_000,
        pullRequests: [],
      },
    );

    expect(items.find((item) => item.kind === TRANSCRIPT_ITEM.SAID)).toMatchObject({
      sender: "Vespin",
      app: true,
      head: { lead: "woke up" },
    });
  });
});

describe("a reaction's row", () => {
  const LINE_ID = "9a3f1c52-7f0e-4a75-9d8b-2f1f6f0c7e11";
  const READER_AGENT = "3c9d2e10-5b7a-4f68-8e21-0a1b2c3d4e5f";

  const received: AgentTranscriptMessage = {
    id: "row-received",
    clientId: LINE_ID,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: "The digest is out." }],
    metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
    sentBy: { name: "Release manager", agent: true, agentId: MANAGER_ID },
    sentAt: 30_000,
  };

  const callOf = (
    tool: string,
    input: WireRecord,
    output: WireRecord,
    before: readonly AgentTranscriptMessage[] = [],
    given: readonly AgentMessageReaction[] = [],
  ) =>
    transcriptItems(
      [
        ...before,
        {
          id: "turn-1",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            {
              type: `tool-${tool}`,
              toolCallId: "call-1",
              state: "output-available",
              input,
              output,
            },
          ],
          startedAt: 60_000,
          finishedAt: 61_000,
        },
      ],
      {
        writing: false,
        readerId: TEAMMATE.userId,
        toggles: NO_TOGGLES,
        now: 180_000,
        pullRequests: [],
        agentId: READER_AGENT,
        messageReactions: messageReactionsOf(given),
        placeAddress: (place) => linkOf(place, "stage"),
      },
    );

  const reactionItem = (
    name: string,
    output: WireRecord = { status: "accepted" },
    before: readonly AgentTranscriptMessage[] = [],
  ) =>
    callOf("react_to_agent", { agentId: MANAGER_ID, name }, output, before).find(
      (item) => item.kind === TRANSCRIPT_ITEM.CALL,
    );

  it("carries the emoji it names, and the name only where no emoji has it", () => {
    expect(reactionItem("tada")).toMatchObject({
      emoji: "🎉",
      line: { verb: "Reacted to the agent's message", subject: undefined },
    });
    expect(reactionItem("party-parrot")).toMatchObject({
      emoji: undefined,
      line: { verb: "Reacted to the agent's message:", subject: "party-parrot" },
    });
  });

  it("names and links the message it reacted to, and its agent where the answer names no message", () => {
    expect(
      reactionItem("thumbsup", { status: "accepted", messageId: LINE_ID }, [received]),
    ).toMatchObject({
      line: { verb: "Reacted to" },
      chip: "Message from Release manager",
      called: { agentId: MANAGER_ID },
      message: `https://vespin.dev/stage/agent/${READER_AGENT}/message/row-received`,
    });
    expect(reactionItem("thumbsup", { status: "accepted", messageId: LINE_ID })).toMatchObject({
      line: { verb: "Reacted to" },
      chip: "Message",
      message: undefined,
    });
    expect(reactionItem("thumbsup", { status: "accepted" }, [received])).toMatchObject({
      line: { verb: "Reacted to a message from" },
      chip: "Release manager",
      agent: `https://vespin.dev/stage/agent/${MANAGER_ID}`,
    });
  });

  it("shows a reaction under the message on both the receiver's and the sender's side", () => {
    const reaction = {
      messageId: LINE_ID,
      kind: "thumbsup",
      emoji: "👍",
      agentId: MANAGER_ID,
      name: "Release manager",
    };

    const shown = [
      {
        kind: "thumbsup",
        emoji: "👍",
        reactors: [expect.objectContaining({ agentId: MANAGER_ID })],
      },
    ];

    const items = callOf(
      "message_agent",
      { agentId: MANAGER_ID, text: "On to the next." },
      { status: "accepted", messageId: LINE_ID },
      [received],
      [reaction],
    );

    expect(items.find((item) => item.kind === TRANSCRIPT_ITEM.SAID)).toMatchObject({
      given: shown,
    });
    expect(items.find((item) => item.kind === TRANSCRIPT_ITEM.CALL)).toMatchObject({
      given: shown,
    });
  });
});
