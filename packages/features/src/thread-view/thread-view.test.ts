import {
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  OBSERVATION_SOURCE,
  START_LINE_BRIEF,
  THREAD_LINE_EVENT,
} from "@repo/wire";
import {
  MESSAGE_PART,
  type Message,
  THREAD_AUTHOR,
  THREAD_EXTERNAL_SOURCE,
  THREAD_KIND,
  type Thread,
} from "@repo/wire/thread";
import { describe, expect, it } from "vitest";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "../manager-chat-live.js";
import { type ManagerChatLine, managerChatView } from "../manager-chat-view.js";
import { type PendingSend, THREAD_FILTER, THREAD_LINE, threadView } from "./index.js";

const MINUTE = 60_000;

const ADA = { kind: THREAD_AUTHOR.MEMBER, member: { userId: "ada", name: "Ada" } } as const;
const GRACE = { kind: THREAD_AUTHOR.MEMBER, member: { userId: "grace", name: "Grace" } } as const;
const GONE = { kind: THREAD_AUTHOR.MEMBER } as const;
const MANAGER = { kind: THREAD_AUTHOR.AGENT, agentId: "manager" } as const;
const CODER = { kind: THREAD_AUTHOR.AGENT, agentId: "coder" } as const;
const SLACK = { kind: THREAD_AUTHOR.EXTERNAL, source: THREAD_EXTERNAL_SOURCE.SLACK } as const;
const GITHUB = { kind: THREAD_AUTHOR.EXTERNAL, source: THREAD_EXTERNAL_SOURCE.GITHUB } as const;
const UNKNOWN = { kind: THREAD_AUTHOR.EXTERNAL } as const;

const CHAT = { subject: { kind: THREAD_KIND.MANAGER_CHAT, agentId: "manager" } } as const;
const REPLIES = { ...CHAT, parentMessageId: "root" } as const;
const INBOX = { subject: { kind: THREAD_KIND.INBOX, itemId: "item" } } as const;
const TRANSCRIPT = { subject: { kind: THREAD_KIND.TRANSCRIPT, conversationId: "talk" } } as const;

const COMMENTS = {
  subject: {
    kind: THREAD_KIND.DESCRIPTION_COMMENT,
    scope: "words",
    quote: "Ship it",
    section: "Scope",
    status: "open",
    revision: 1,
  },
} as const;

const TEXT = { type: MESSAGE_PART.TEXT, text: "Ok" } as const;
const TOOL_CALL = { type: MESSAGE_PART.STORED, part: { type: "tool-bash" } } as const;

function said(
  id: string,
  minute: number,
  author: Message["author"],
  rest: Partial<Message> = {},
): Message {
  return {
    id,
    threadId: "thread",
    seq: minute * 60,
    role: author.kind === THREAD_AUTHOR.AGENT ? "assistant" : "user",
    author,
    parts: [TEXT],
    createdAt: minute * MINUTE,
    ...rest,
  };
}

function sending(clientKey: string, minute: number, rest: Partial<PendingSend> = {}): PendingSend {
  return { clientKey, sentAt: minute * MINUTE, ...rest };
}

function view(
  messages: readonly Message[],
  rest: Partial<Omit<Parameters<typeof threadView>[0], "messages">> = {},
) {
  return threadView({
    thread: CHAT,
    messages,
    mark: {},
    pending: [],
    viewerId: "ada",
    filter: THREAD_FILTER.ALL,
    ...rest,
  });
}

function runsOf(lines: ReturnType<typeof view>["lines"]): readonly string[] {
  const runs: string[] = [];

  for (const { key, opens } of lines) {
    if (opens) runs.push(key);
    else runs.push(`${runs.pop()} ${key}`);
  }

  return runs;
}

describe("grouping", () => {
  it.each([
    {
      rule: "one sender within ten minutes",
      messages: [said("a", 0, MANAGER), said("b", 10, MANAGER), said("c", 21, MANAGER)],
      runs: ["a b", "c"],
    },
    {
      rule: "each member apart",
      messages: [said("a", 0, ADA), said("b", 1, ADA), said("c", 2, GRACE), said("d", 3, MANAGER)],
      runs: ["a b", "c", "d"],
    },
    {
      rule: "each agent apart",
      messages: [said("a", 0, MANAGER), said("b", 1, CODER), said("c", 2, CODER)],
      runs: ["a", "b c"],
    },
    {
      rule: "typed and sent through an app apart",
      messages: [
        said("a", 0, ADA),
        said("b", 1, ADA, { via: { clientId: "cursor" } }),
        said("c", 2, ADA, { via: { clientId: "cursor" } }),
      ],
      runs: ["a", "b c"],
    },
    {
      rule: "a sender no one can name alone",
      messages: [
        said("a", 0, GONE),
        said("b", 1, GONE),
        said("c", 2, UNKNOWN),
        said("d", 3, UNKNOWN),
        said("e", 4, SLACK),
        said("f", 5, SLACK),
      ],
      runs: ["a", "b", "c", "d", "e", "f"],
    },
    {
      rule: "newest-first rows in their thread's order",
      messages: [said("b", 1, ADA), said("a", 0, ADA)],
      runs: ["a b"],
    },
  ])("keeps $rule", ({ messages, runs }) => {
    expect(runsOf(view(messages).lines)).toEqual(runs);
  });

  it("closes a run where the next one opens", () => {
    const { lines } = view([said("a", 0, ADA), said("b", 1, ADA), said("c", 2, MANAGER)]);

    expect(lines.map(({ closes }) => closes)).toEqual([false, true, true]);
  });

  it("breaks a comment run at a resolve, and draws no line for an agent being asked", () => {
    const event = (kind: "asked" | "resolved") => ({
      parts: [{ type: MESSAGE_PART.EVENT, event: kind } as const],
    });

    const { lines } = view(
      [
        said("a", 0, ADA),
        said("asked", 1, ADA, event("asked")),
        said("b", 2, ADA),
        said("resolved", 3, ADA, event("resolved")),
        said("c", 4, ADA),
      ],
      { thread: COMMENTS },
    );

    expect(runsOf(lines)).toEqual(["a b", "resolved", "c"]);
  });

  it("leaves out a line taken back before a turn took it", () => {
    const { lines } = view([
      said("a", 0, ADA, { withdrawnAt: 1 }),
      said("b", 1, ADA, { withdrawnAt: 1, turnId: "turn" }),
    ]);

    expect(runsOf(lines)).toEqual(["b"]);
  });
});

describe("the unread line", () => {
  const thread = [
    said("root", 1, MANAGER),
    said("own", 2, ADA),
    said("second", 3, MANAGER),
    said("third", 4, MANAGER),
  ];

  const unanswered = thread.filter(({ id }) => id !== "own");
  const read = (minute: number) => ({ readThrough: minute * MINUTE });

  it.each<{
    where: string;
    thread: Pick<Thread, "subject" | "parentMessageId">;
    messages: readonly Message[];
    mark: { readonly readThrough?: number; readonly markedUnread?: boolean };
    newFrom: string | undefined;
    unread: boolean;
  }>([
    {
      where: "a chat, above the first message someone else wrote since",
      thread: CHAT,
      messages: thread,
      mark: read(1),
      newFrom: "second",
      unread: true,
    },
    {
      where: "a chat marked unread by hand, above the reader's own message too",
      thread: CHAT,
      messages: thread,
      mark: { ...read(1), markedUnread: true },
      newFrom: "own",
      unread: true,
    },
    {
      where: "a chat with a later message of the reader's, still where it was",
      thread: CHAT,
      messages: [...thread, said("later", 5, ADA)],
      mark: read(1),
      newFrom: "second",
      unread: true,
    },
    {
      where: "a chat never read, nowhere",
      thread: CHAT,
      messages: thread,
      mark: {},
      newFrom: undefined,
      unread: false,
    },
    {
      where: "an Inbox thread never read, above its first message",
      thread: INBOX,
      messages: unanswered,
      mark: {},
      newFrom: "root",
      unread: true,
    },
    {
      where: "an Inbox thread, above the first message since",
      thread: INBOX,
      messages: unanswered,
      mark: read(3),
      newFrom: "third",
      unread: true,
    },
    {
      where: "an Inbox thread the reader answered, below the answer",
      thread: INBOX,
      messages: thread,
      mark: {},
      newFrom: "second",
      unread: true,
    },
    {
      where: "an Inbox thread marked unread with nothing since, above the latest",
      thread: INBOX,
      messages: unanswered,
      mark: { ...read(9), markedUnread: true },
      newFrom: "third",
      unread: true,
    },
    {
      where: "an Inbox thread read to its end, nowhere",
      thread: INBOX,
      messages: unanswered,
      mark: read(4),
      newFrom: undefined,
      unread: false,
    },
    {
      where: "a reply thread never read, above its first reply",
      thread: REPLIES,
      messages: unanswered.map((message) => ({ ...message, parentMessageId: "root" })),
      mark: {},
      newFrom: "root",
      unread: true,
    },
    {
      where: "a comment thread, nowhere though it is unread",
      thread: COMMENTS,
      messages: thread,
      mark: read(1),
      newFrom: undefined,
      unread: true,
    },
    {
      where: "a transcript, nowhere",
      thread: TRANSCRIPT,
      messages: thread,
      mark: read(1),
      newFrom: undefined,
      unread: true,
    },
  ])("stands in $where", ({ thread: opened, messages, mark, newFrom, unread }) => {
    expect(view(messages, { thread: opened, mark })).toMatchObject({ newFrom, unread });
  });

  it("opens a run under it", () => {
    const { lines } = view(unanswered, { mark: read(3) });

    expect(runsOf(lines)).toEqual(["root second", "third"]);
  });
});

describe("sends that have not landed", () => {
  it("draws a pending send in the reader's run, and a refused one alone", () => {
    const refused = { failure: "not-permitted" };

    const { lines } = view([said("a", 0, ADA)], {
      pending: [sending("d", 3), sending("c", 2, { refused }), sending("b", 1)],
    });

    expect(runsOf(lines)).toEqual(["a b", "c", "d"]);
    expect(lines.map(({ kind }) => kind)).toEqual([
      THREAD_LINE.MESSAGE,
      THREAD_LINE.SENDING,
      THREAD_LINE.REFUSED,
      THREAD_LINE.SENDING,
    ]);
    expect(lines[2]).toMatchObject({ send: { refused } });
  });

  it("drops a send once its message is held, under the same key", () => {
    const pending = [sending("key", 1), sending("chosen-id", 2, { refused: true })];

    const { lines } = view(
      [said("a", 1, ADA, { clientKey: "key" }), said("chosen-id", 2, MANAGER)],
      { pending },
    );

    expect(lines.map(({ kind, key }) => [kind, key])).toEqual([
      [THREAD_LINE.MESSAGE, "key"],
      [THREAD_LINE.MESSAGE, "chosen-id"],
    ]);
  });
});

describe("replies", () => {
  const root = said("root", 0, ADA);
  const reply = said("reply", 1, MANAGER, { parentMessageId: "root" });

  it("stand under their parent, with the reader's own on its way", () => {
    const { lines, replies } = view([root, reply, said("next", 2, ADA)], {
      pending: [sending("going", 3, { parentMessageId: "root" })],
    });

    expect(runsOf(lines)).toEqual(["root next"]);
    expect(runsOf(replies.get("root")?.lines ?? [])).toEqual(["reply", "going"]);
    expect(replies.get("root")?.count).toBe(1);
  });

  it.each([
    { counted: 5, count: 5 },
    { counted: 0, count: 1 },
  ])("count $count where the service counted $counted and one is held", ({ counted, count }) => {
    const replyThreads = [{ parentMessageId: "root", replies: { count: counted, repliers: [] } }];

    expect(view([root, reply], { replyThreads }).replies.get("root")?.count).toBe(count);
  });

  it("are the thread's own lines where their thread is the one opened", () => {
    const { lines, replies } = view([reply], {
      thread: REPLIES,
      pending: [sending("going", 2, { parentMessageId: "root" })],
    });

    expect(runsOf(lines)).toEqual(["reply", "going"]);
    expect(replies.size).toBe(0);
  });
});

describe("the filter", () => {
  const ask = {
    type: MESSAGE_PART.ASK,
    ask: { type: "do", steps: ["Merge it"], status: "open" },
  } as const;

  const messages = [
    said("typed", 0, ADA),
    said("from-slack", 1, SLACK),
    said("unnamed", 2, UNKNOWN),
    said("newer", 3, ADA, { parts: [{ type: MESSAGE_PART.UNKNOWN }] }),
    said("github", 4, GITHUB),
    said("narrated", 5, MANAGER),
    said("worked", 6, MANAGER, { parts: [TOOL_CALL] }),
    said("asked", 7, MANAGER, { parts: [TOOL_CALL, ask] }),
    said("addressed", 8, MANAGER, { addressedTo: ADA.member }),
  ];

  const TO_PEOPLE = ["typed", "from-slack", "unnamed", "newer", "asked", "addressed"];

  it.each([
    { thread: CHAT, filter: THREAD_FILTER.ALL, ids: messages.map(({ id }) => id) },
    { thread: TRANSCRIPT, filter: THREAD_FILTER.SAID_TO_PERSON, ids: TO_PEOPLE },
    {
      thread: CHAT,
      filter: THREAD_FILTER.SAID_TO_PERSON,
      ids: [...TO_PEOPLE.slice(0, 4), "narrated", ...TO_PEOPLE.slice(4)],
    },
  ])("$filter keeps $ids in a $thread.subject.kind", ({ thread, filter, ids }) => {
    expect(view(messages, { thread, filter }).lines.map(({ key }) => key)).toEqual(ids);
  });

  it("said to a person leaves an ask's tool calls to the transcript", () => {
    const { lines } = view(messages, { filter: THREAD_FILTER.SAID_TO_PERSON });
    const asked = lines.find(({ key }) => key === "asked");

    expect(asked).toMatchObject({ message: { parts: [ask] } });
  });
});

describe("the chat view of a Manager's thread", () => {
  const typed = { channel: MESSAGE_CHANNEL.TYPED };
  const spoken = { channel: MESSAGE_CHANNEL.VOICE, voice_session_id: "call", line_key: "line" };
  const inboxLine = { channel: MESSAGE_CHANNEL.THREAD, item_id: "item" };
  const modelTurn = { author: MESSAGE_AUTHOR.MODEL };

  const ask = {
    type: MESSAGE_PART.ASK,
    ask: { type: "do", steps: ["Merge it"], status: "open" },
  } as const;

  const words = (text: string) => ({ type: MESSAGE_PART.TEXT, text }) as const;

  function row(id: string, minute: number, rest: Partial<ManagerChatLiveMessage> = {}) {
    return {
      id,
      seq: minute * 60,
      clientKey: id,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "",
      text: "Ok",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: minute * MINUTE,
      editedAt: null,
      ...rest,
    } satisfies ManagerChatLiveMessage;
  }

  const byAda = { authorKind: MANAGER_CHAT_AUTHOR.PERSON, authorUserId: "ada" } as const;
  const inSlack = { authorKind: MANAGER_CHAT_AUTHOR.PERSON, slackWritten: true } as const;
  const underAsk = { parentMessageId: "asks" } as const;

  const CONVERSATION: readonly {
    readonly message: Message;
    readonly today?: ManagerChatLiveMessage;
  }[] = [
    {
      message: said("started", 0, ADA, {
        metadata: { channel: MESSAGE_CHANNEL.START, brief: START_LINE_BRIEF.PROMPT },
      }),
      today: row("started", 0, byAda),
    },
    {
      message: said("typed", 1, ADA, { metadata: typed, parts: [words("Ship it")] }),
      today: row("typed", 1, { ...byAda, text: "Ship it" }),
    },
    { message: said("works", 2, MANAGER, { metadata: modelTurn, parts: [TOOL_CALL, TEXT] }) },
    { message: said("narrates", 3, MANAGER, { metadata: modelTurn }) },
    { message: said("replies", 4, MANAGER), today: row("replies", 4) },
    { message: said("asks", 5, MANAGER, { parts: [TEXT, ask] }), today: row("asks", 5) },
    {
      message: said("answers", 6, ADA, {
        ...underAsk,
        metadata: { ...inboxLine, event: THREAD_LINE_EVENT.ANSWER },
      }),
      today: row("answers", 6, { ...byAda, threadRoot: "asks" }),
    },
    {
      message: said("thanks", 7, MANAGER, underAsk),
      today: row("thanks", 7, { threadRoot: "asks" }),
    },
    {
      message: said("closes-elsewhere", 8, ADA, {
        metadata: { ...inboxLine, event: THREAD_LINE_EVENT.CLOSE },
      }),
    },
    { message: said("edited", 9, ADA, { metadata: { ...typed, app_words: true } }) },
    {
      message: said("comments", 10, ADA, {
        metadata: { channel: MESSAGE_CHANNEL.COMMENT, thread_id: "comment" },
      }),
    },
    {
      message: said("reports", 11, CODER, {
        role: "user",
        metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
      }),
    },
    { message: said("reviewed", 12, GITHUB) },
    {
      message: said(
        "woken",
        13,
        { kind: "external", source: "app" },
        {
          metadata: { channel: MESSAGE_CHANNEL.APP },
        },
      ),
    },
    {
      message: said(
        "fired",
        14,
        { kind: "external", source: "automation" },
        {
          metadata: { channel: MESSAGE_CHANNEL.AUTOMATION },
        },
      ),
    },
    { message: said("noticed", 15, ADA, { metadata: { source: OBSERVATION_SOURCE.HOOK } }) },
    {
      message: said("slacked", 16, SLACK, {
        metadata: { channel: MESSAGE_CHANNEL.SLACK, words: "Ok" },
      }),
      today: row("slacked", 16, inSlack),
    },
    {
      message: said("asks-aloud", 17, ADA, {
        metadata: { ...spoken, author: MESSAGE_AUTHOR.DEVELOPER },
      }),
      today: row("asks-aloud", 17, byAda),
    },
    {
      message: said("says-aloud", 18, MANAGER, {
        parentMessageId: "asks-aloud",
        metadata: { ...spoken, author: MESSAGE_AUTHOR.VOICE_MODEL },
      }),
      today: row("says-aloud", 18, { threadRoot: "asks-aloud" }),
    },
    {
      message: said("hands-over", 19, ADA, {
        metadata: { ...spoken, author: MESSAGE_AUTHOR.VOICE_MODEL },
      }),
    },
  ];

  const chatView = (messages: readonly Message[]) =>
    view(messages, { filter: THREAD_FILTER.SAID_TO_PERSON });

  function drawnNow(lines: ReturnType<typeof view>["lines"]) {
    return lines.map(({ key, opens, closes, ...line }) => ({
      id: key,
      text:
        line.kind === THREAD_LINE.MESSAGE
          ? line.message.parts.flatMap((part) => (part.type === "text" ? part.text : [])).join("")
          : undefined,
      opens,
      closes,
    }));
  }

  function drawnToday(lines: readonly ManagerChatLine[]) {
    return lines.map(({ message, place }) => ({ id: message.id, text: message.text, ...place }));
  }

  it("equals today's chat rows, message for message, with replies under the same parents", () => {
    const rows = CONVERSATION.flatMap(({ today }) => today ?? []).toReversed();
    const today = managerChatView(rows, [], { running: undefined });
    const now = chatView(CONVERSATION.map(({ message }) => message));

    expect(drawnNow(now.lines)).toEqual(drawnToday(today.top));

    expect([...now.replies].map(([root, { lines }]) => [root, drawnNow(lines)])).toEqual(
      [...today.threads].map(([root, lines]) => [root, drawnToday(lines)]),
    );
  });

  it.each([
    { pair: "the same client key", one: { clientKey: "key" }, twin: { clientKey: "key" } },
    { pair: "the other's id as its client key", one: { clientKey: "twin" }, twin: {} },
    { pair: "its id as the other's client key", one: {}, twin: { clientKey: "one" } },
  ])("shows a twin pair once where one holds $pair", ({ one, twin }) => {
    const { lines, replies } = chatView([
      said("twin", 2, ADA, { ...underAsk, ...twin }),
      said("asks", 0, MANAGER, { parts: [ask] }),
      said("one", 1, ADA, { ...underAsk, ...one }),
      said("next", 3, ADA, underAsk),
    ]);

    const under = replies.get("asks");

    expect(lines).toHaveLength(1);
    expect(under?.count).toBe(2);
    expect(
      under?.lines.map((line) => (line.kind === THREAD_LINE.MESSAGE ? line.message.id : line.kind)),
    ).toEqual(["one", "next"]);
  });
});
