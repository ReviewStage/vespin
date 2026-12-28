import { assert, describe, expect, it } from "vitest";
import { inboxAskingThread, inboxItemOfRow, inboxRowOf } from "./inbox-digest.js";
import { EMPTY_INBOX_DRAFT, inboxThreadSend } from "./inbox-draft.js";
import { SETTLED_SAID } from "./inbox-list-model.js";
import { answerEdited, answerEditSaves } from "./inbox-settled-asks.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";
import {
  CHAT_ASK,
  CHAT_ASK_SURFACE,
  CHAT_THREAD_LINE,
  type ChatThreadAsk,
  chatAnswerShown,
  chatAskOf,
  chatLineOpens,
  chatLineSettled,
  chatSetAsideAsk,
  chatThreadAsk,
  chatThreadLines,
  chatThreadLinesWithQuiet,
  chatThreadSummaryReplies,
  chatWordsSent,
  feedThreadLines,
  mergedChatThreadAsks,
} from "./manager-chat-ask.js";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatThreadSummary,
} from "./manager-chat-live.js";
import { chatRowThreadReplies } from "./manager-chat-thread-summary.js";

const ADA = { userId: "user-ada", name: "Ada Lovelace" } as const;

const ASK_ROW = "a3c9e1f4";

const ASK: InboxMessage = {
  id: "0b0e0f0a-0000-4000-8000-000000000001",
  author: INBOX_MESSAGE_AUTHOR.AGENT,
  text: "Merge #128 now?",
  createdAt: 1_000,
};

const SAID: InboxMessage = {
  id: "0b0e0f0a-0000-4000-8000-000000000002",
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  member: ADA,
  text: "The dialog looks right.",
  createdAt: 2_000,
};

const ANSWERS = { ask: ASK.id, reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] };

function chatRow(id: string, fields: Partial<ManagerChatLiveMessage>): ManagerChatLiveMessage {
  return {
    id,
    seq: 0,
    clientKey: id,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: "",
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: 0,
    editedAt: null,
    ...fields,
  };
}

const ANSWERED: ChatThreadAsk<{ readonly key: string }> = {
  item: { key: ASK_ROW },
  thread: [ASK, { ...SAID, answers: ANSWERS }],
  resolves: [],
};

const REPLY = "f2b8d415";

const LAID_UNDER_KEY: ChatThreadAsk<{ readonly key: string }> = {
  item: { key: ASK_ROW },
  thread: [ASK, { ...SAID, id: REPLY, answers: ANSWERS }],
  resolves: [],
};

const KEYED_ONLY: ChatThreadAsk<{ readonly key: string }> = {
  item: { key: ASK_ROW },
  thread: [ASK, { ...SAID, clientKey: REPLY, answers: ANSWERS }],
  resolves: [],
};

const RESOLVED: ChatThreadAsk<{ readonly key: string }> = {
  item: { key: ASK_ROW },
  thread: [ASK, SAID],
  resolves: [{ key: ASK.id, id: SAID.id, closer: ADA, note: SAID, at: 2_000 }],
};

describe("a member's chat row on a Manager's ask", () => {
  it.each([
    {
      said: "an answer",
      asks: ANSWERED,
      row: { inboxMessageId: SAID.id, answers: ANSWERS },
      drawn: { kind: CHAT_THREAD_LINE.CHAT, askThread: ANSWERED.thread, resolve: undefined },
    },
    {
      said: "an answer the Inbox still lays under its client key",
      asks: LAID_UNDER_KEY,
      row: { inboxMessageId: SAID.id, answers: ANSWERS },
      drawn: {
        kind: CHAT_THREAD_LINE.CHAT,
        askThread: LAID_UNDER_KEY.thread,
        resolve: undefined,
      },
    },
    {
      said: "an answer whose chat row shares only its send's client key",
      asks: KEYED_ONLY,
      row: { answers: ANSWERS },
      drawn: { kind: CHAT_THREAD_LINE.CHAT, askThread: KEYED_ONLY.thread, resolve: undefined },
    },
    {
      said: "a resolve's note",
      asks: RESOLVED,
      row: { inboxMessageId: SAID.id },
      drawn: {
        kind: CHAT_THREAD_LINE.CHAT,
        askThread: RESOLVED.thread,
        resolve: RESOLVED.resolves[0],
      },
    },
  ])(
    "draws $said once, as the member's chat row, with no Inbox line beside it",
    ({ asks, row, drawn }) => {
      const reply = chatRow(REPLY, {
        ...row,
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: ADA.userId,
        authorName: ADA.name,
        text: SAID.text,
        threadRoot: ASK_ROW,
        createdAt: 2_000,
      });

      const lines = chatThreadLines([chatRow(ASK_ROW, { createdAt: 500 }), reply], [asks]);

      expect(
        lines.map((line) =>
          line.kind === CHAT_THREAD_LINE.CHAT
            ? { kind: line.kind, askThread: line.asked?.thread, resolve: line.resolve }
            : { kind: line.kind },
        ),
      ).toEqual([{ kind: CHAT_THREAD_LINE.CHAT, askThread: undefined, resolve: undefined }, drawn]);
    },
  );

  it("keeps a resolve's line where its note's chat row is held but not drawn", () => {
    const folded = chatRow("f2b8d415", { inboxMessageId: SAID.id, threadRoot: ASK_ROW });
    const root = chatRow(ASK_ROW, { createdAt: 500 });

    const lines = chatThreadLines([root], [RESOLVED], [root, folded]);

    expect(lines.map((line) => line.kind)).toEqual([
      CHAT_THREAD_LINE.CHAT,
      CHAT_THREAD_LINE.RESOLVED,
    ]);
  });
});

const REASON = "Found the answer in the runbook.";

const WITHDRAW_ROW = "c41d7a20";

const WITHDRAW_NOTE: InboxMessage = {
  id: "0b0e0f0a-0000-4000-8000-000000000003",
  author: INBOX_MESSAGE_AUTHOR.AGENT,
  text: REASON,
  createdAt: 3_000,
};

const WITHDRAWN_STANDING: NonNullable<InboxMessage["ask"]> = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Merge now" }, { label: "Wait" }],
  status: INBOX_ASK_STATUS.WITHDRAWN,
  withdrawnReason: REASON,
  withdrawnAt: 3_000,
};

const WITHDRAWN_ASK: InboxMessage = {
  ...ASK,
  ask: { ...WITHDRAWN_STANDING, withdrawnNote: { id: WITHDRAW_NOTE.id, chatId: WITHDRAW_ROW } },
};

const WITHDRAWN_ITEM: Omit<InboxItem, "thread"> = {
  id: "8a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a2b",
  agentId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  key: ASK_ROW,
  revision: 1,
  version: 1,
  title: "Merge #128",
  needsReply: true,
  status: INBOX_STATUS.CLOSED,
  startedBy: ADA,
  postedAt: 1_000,
  updatedAt: 3_000,
};

const WITHDRAWN = chatThreadAsk(WITHDRAWN_ITEM, [WITHDRAWN_ASK, WITHDRAW_NOTE]);

function withdrawRow(id: string, createdAt = 3_000): ManagerChatLiveMessage {
  return chatRow(id, { text: REASON, threadRoot: ASK_ROW, inboxMessageId: null, createdAt });
}

function settledLines(lines: ReturnType<typeof chatThreadLinesWithQuiet>) {
  return lines.map((line) =>
    line.kind === CHAT_THREAD_LINE.CHAT ? [line.message.id, chatLineSettled(line)] : line.kind,
  );
}

describe("an agent's withdraw of its ask in a Manager's chat", () => {
  it("draws the reason once, on the chat row the withdraw names", () => {
    const root = chatRow(ASK_ROW, { createdAt: 500 });
    const lines = chatThreadLinesWithQuiet([root, withdrawRow(WITHDRAW_ROW)], [WITHDRAWN]);

    expect(settledLines(lines)).toEqual([
      [ASK_ROW, undefined],
      [WITHDRAW_ROW, SETTLED_SAID.WITHDREW],
    ]);
  });

  it("leaves an earlier same-worded agent reply plain and draws the withdraw on its named row", () => {
    const root = chatRow(ASK_ROW, { createdAt: 500 });

    const lines = chatThreadLinesWithQuiet(
      [root, withdrawRow("c41d7a1f", 2_000), withdrawRow(WITHDRAW_ROW)],
      [WITHDRAWN],
    );

    expect(settledLines(lines)).toEqual([
      [ASK_ROW, undefined],
      ["c41d7a1f", undefined],
      [WITHDRAW_ROW, SETTLED_SAID.WITHDREW],
    ]);
  });

  it("draws a withdraw that names no row as its own line, never claiming a same-worded reply", () => {
    const asked = chatThreadAsk(WITHDRAWN_ITEM, [{ ...WITHDRAWN_ASK, ask: WITHDRAWN_STANDING }]);
    const root = chatRow(ASK_ROW, { createdAt: 500 });
    const lines = chatThreadLinesWithQuiet([root, withdrawRow(WITHDRAW_ROW)], [asked]);

    expect(settledLines(lines)).toEqual([
      [ASK_ROW, undefined],
      [WITHDRAW_ROW, undefined],
      CHAT_THREAD_LINE.QUIET,
    ]);
  });

  it("stands the withdraw apart, so the agent's next words open a message of their own", () => {
    const root = chatRow(ASK_ROW, { createdAt: 500 });

    const next = chatRow("c41d7a21", {
      text: "Merging now.",
      threadRoot: ASK_ROW,
      createdAt: 3_060,
    });

    const lines = chatThreadLinesWithQuiet([root, withdrawRow(WITHDRAW_ROW), next], [WITHDRAWN]);

    expect(lines.map((line, at) => chatLineOpens(line, lines[at - 1]))).toEqual([
      false,
      true,
      true,
    ]);
  });

  it("counts the withdraw once, as the row the thread's summary already counts", () => {
    const summary = { count: 2, lastAt: 3_000, repliers: [], asked: [] };

    expect(chatThreadSummaryReplies(summary, [WITHDRAWN])).toMatchObject({
      count: 2,
      lastAt: 3_000,
    });
  });
});

describe("an agent's replace of its ask", () => {
  it("says the agent replaced it with its newer question as a settled line, at the newer question's time", () => {
    const replaced: InboxMessage = {
      ...ASK,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Merge now" }, { label: "Wait" }],
        status: INBOX_ASK_STATUS.REPLACED,
      },
    };

    const newer: InboxMessage = {
      id: "0b0e0f0a-0000-4000-8000-000000000004",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Merge #129 instead?",
      createdAt: 4_000,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Yes" }, { label: "No" }],
        status: INBOX_ASK_STATUS.OPEN,
      },
    };

    const { quiet } = chatThreadAsk(WITHDRAWN_ITEM, [replaced, newer]);

    expect(quiet).toEqual([
      {
        key: ASK.id,
        kind: "replaced",
        said: SETTLED_SAID.REPLACED_BY_QUESTION,
        why: undefined,
        note: undefined,
        at: 4_000,
      },
    ]);
  });
  it("names the ask that replaced it from another thread item, at the moment it was replaced", () => {
    const replaced: InboxMessage = {
      ...ASK,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Merge now" }, { label: "Wait" }],
        status: INBOX_ASK_STATUS.REPLACED,
      },
    };

    const replacedBy = {
      id: "5d6e7f80-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
      key: "c41d7a30",
      title: "Merge #129 instead?",
    };

    const item = { ...WITHDRAWN_ITEM, settledAt: 5_000, replacedBy };
    const { quiet } = chatThreadAsk(item, [replaced]);

    expect(quiet).toEqual([
      {
        key: ASK.id,
        kind: "replaced",
        said: SETTLED_SAID.REPLACED_BY_QUESTION,
        why: undefined,
        note: undefined,
        at: 5_000,
        replacement: { ...replacedBy, agentId: WITHDRAWN_ITEM.agentId },
      },
    ]);
  });
});

describe("where the line that an ask was replaced stands", () => {
  const NEWER_ROW = "c41d7a30";

  const replaced = chatThreadAsk(
    {
      ...WITHDRAWN_ITEM,
      closedReason: "Asked again later in this thread.",
      settledAt: 4_400,
      replacedBy: {
        id: "5d6e7f80-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
        key: NEWER_ROW,
        title: "Merge #129 instead?",
      },
    },
    [
      {
        ...ASK,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Merge now" }, { label: "Wait" }],
          status: INBOX_ASK_STATUS.REPLACED,
        },
      },
    ],
  );

  const root = chatRow(ASK_ROW, { createdAt: 1_000 });
  const between = chatRow(REPLY, { threadRoot: ASK_ROW, createdAt: 2_000 });
  const newer = chatRow(NEWER_ROW, { threadRoot: ASK_ROW, createdAt: 4_000 });
  const after = chatRow("c41d7a31", { threadRoot: ASK_ROW, createdAt: 4_200 });

  it("is right above the newer question, though the ask settles after that question is written", () => {
    expect(
      settledLines(chatThreadLinesWithQuiet([root, between, newer, after], [replaced])),
    ).toEqual([
      [ASK_ROW, undefined],
      [REPLY, undefined],
      CHAT_THREAD_LINE.QUIET,
      [NEWER_ROW, undefined],
      ["c41d7a31", undefined],
    ]);
  });

  it("is right above the newest question asked by then, where the item names no replacement", () => {
    const { replacedBy: _unnamed, ...item } = replaced.item;

    const asks: readonly ChatThreadAsk<{ readonly key: string }>[] = [
      chatThreadAsk(item, replaced.thread),
      { item: { key: NEWER_ROW }, thread: [], resolves: [] },
    ];

    expect(
      settledLines(chatThreadLinesWithQuiet([root, between, newer, after], asks)).slice(0, 4),
    ).toEqual([
      [ASK_ROW, undefined],
      [REPLY, undefined],
      CHAT_THREAD_LINE.QUIET,
      [NEWER_ROW, undefined],
    ]);
  });

  it("is at the moment the ask settled while the newer question has not loaded", () => {
    expect(settledLines(chatThreadLinesWithQuiet([root, between], [replaced]))).toEqual([
      [ASK_ROW, undefined],
      [REPLY, undefined],
      CHAT_THREAD_LINE.QUIET,
    ]);
  });
});

describe("a Manager's settled ask on its own chat message", () => {
  const replaced: InboxMessage = {
    ...ASK,
    ask: {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Merge now" }, { label: "Wait" }],
      status: INBOX_ASK_STATUS.REPLACED,
    },
  };

  it.each([
    { said: "withdrew", thread: [WITHDRAWN_ASK, WITHDRAW_NOTE] },
    { said: "replaced", thread: [replaced] },
  ])(
    "stands whole in its thread, every option unpicked, once the Manager $said it",
    ({ thread }) => {
      const item: InboxItem = { ...WITHDRAWN_ITEM, thread };

      expect(chatSetAsideAsk(inboxRowOf(item), item.thread, CHAT_ASK_SURFACE.THREAD)).toEqual(
        thread[0]?.ask,
      );
    },
  );

  it.each([
    { said: "withdrew", thread: [WITHDRAWN_ASK, WITHDRAW_NOTE] },
    { said: "replaced", thread: [replaced] },
  ])("draws no options in the main chat once the Manager $said it", ({ thread }) => {
    const item: InboxItem = { ...WITHDRAWN_ITEM, thread };

    expect(chatSetAsideAsk(inboxRowOf(item), item.thread, CHAT_ASK_SURFACE.CHAT)).toBe(undefined);
  });

  it("drops a resolved-without-answer ask from the agent's chat message", () => {
    const resolvedAsk: InboxMessage = {
      ...ASK,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Merge now" }, { label: "Wait" }],
        status: INBOX_ASK_STATUS.WITHDRAWN,
        withdrawnBy: ADA.userId,
        withdrawnAt: 3_000,
      },
    };

    const item: InboxItem = { ...WITHDRAWN_ITEM, thread: [resolvedAsk] };

    expect(chatSetAsideAsk(inboxRowOf(item), item.thread, CHAT_ASK_SURFACE.THREAD)).toBe(undefined);
  });

  it("stands withdrawn as its row says, over an open copy the device kept before the withdraw", () => {
    const keptOpen: InboxMessage = {
      ...ASK,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Merge now" }, { label: "Wait" }],
        status: INBOX_ASK_STATUS.OPEN,
      },
    };

    const row = inboxRowOf({ ...WITHDRAWN_ITEM, thread: [WITHDRAWN_ASK, WITHDRAW_NOTE] });

    expect(chatSetAsideAsk(row, [keptOpen], CHAT_ASK_SURFACE.THREAD)).toEqual(WITHDRAWN_ASK.ask);
  });

  it("stands from the messages kept on the device once its message has fallen out of its row's digest", () => {
    const later = ["c", "d", "e", "f", "a", "b"].map(
      (last, at): InboxMessage => ({
        id: `0b0e0f0a-0000-4000-8000-00000000010${last}`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Still on it.",
        createdAt: 4_000 + at,
      }),
    );

    const thread = [WITHDRAWN_ASK, WITHDRAW_NOTE, ...later];

    expect(
      chatSetAsideAsk(inboxRowOf({ ...WITHDRAWN_ITEM, thread }), thread, CHAT_ASK_SURFACE.THREAD),
    ).toEqual(WITHDRAWN_ASK.ask);
  });
});

it("a Manager's open question kept on the device as its digest alone still offers its answer controls, and sends a choice as its answer", () => {
  const asked: InboxMessage = {
    ...ASK,
    ask: {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Merge now" }, { label: "Wait" }],
      status: INBOX_ASK_STATUS.OPEN,
    },
  };

  const kept = inboxItemOfRow(
    inboxRowOf({
      id: "0b0e0f0a-0000-4000-8000-000000000009",
      agentId: "agent-manager",
      key: ASK_ROW,
      revision: 2,
      version: INBOX_WIRE_VERSION,
      title: "Merge #128?",
      needsReply: true,
      status: INBOX_STATUS.OPEN,
      thread: [asked],
      postedAt: 1_000,
      updatedAt: 1_000,
    }),
  );

  const ask = chatAskOf(kept, ADA.userId);

  const sent = inboxThreadSend(inboxAskingThread(kept), {
    ...EMPTY_INBOX_DRAFT,
    choices: ["Merge now"],
  });

  expect({ kind: ask?.kind, ask: ask?.ask, answers: sent?.answers }).toEqual({
    kind: CHAT_ASK.READER,
    ask: asked.ask,
    answers: { ask: asked.id, reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] },
  });
});

describe("a member's answer edited to another pick", () => {
  const asked: InboxMessage = {
    ...ASK,
    ask: {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Merge now" }, { label: "Wait" }],
      status: INBOX_ASK_STATUS.ANSWERED,
    },
  };

  const now = { ask: ASK.id, reply: INBOX_REPLY.CHOSE, choices: ["Wait"] };

  const shown = chatAnswerShown({
    askThread: [asked, { ...SAID, answers: now }],
    message: { answers: now },
  });

  it("offers the picks standing now to edit", () => {
    expect(shown?.edit?.answered.draft.choices).toEqual(["Wait"]);
  });

  it("folds an ask answered in words alone or resolved with a chat note", () => {
    const wordsOnly = { ask: ASK.id, reply: INBOX_REPLY.ANSWERED };

    expect(
      chatAnswerShown({
        askItem: { id: WITHDRAWN_ITEM.id, title: WITHDRAWN_ITEM.title },
        askThread: [asked, { ...SAID, answers: wordsOnly }],
        message: { answers: wordsOnly },
      })?.ask,
    ).toMatchObject({ ask: asked.ask, folded: true, title: WITHDRAWN_ITEM.title });

    const resolvedAsk: InboxMessage = {
      ...ASK,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Merge now" }, { label: "Wait" }],
        status: INBOX_ASK_STATUS.WITHDRAWN,
        withdrawnBy: ADA.userId,
        withdrawnAt: 2_000,
      },
    };

    expect(
      chatAnswerShown({
        askItem: { id: WITHDRAWN_ITEM.id, title: WITHDRAWN_ITEM.title },
        askThread: [resolvedAsk, SAID],
        resolve: { key: ASK.id, id: SAID.id, closer: ADA, note: SAID, at: 2_000 },
        message: {},
      })?.ask,
    ).toMatchObject({
      ask: resolvedAsk.ask,
      itemId: WITHDRAWN_ITEM.id,
      folded: true,
      title: WITHDRAWN_ITEM.title,
    });
  });

  it("offers a resolved ask's options to edit, and sends a pick as its answer", () => {
    const resolvedAsk: InboxMessage = {
      ...ASK,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Merge now" }, { label: "Wait" }],
        status: INBOX_ASK_STATUS.WITHDRAWN,
        withdrawnBy: ADA.userId,
        withdrawnAt: 2_000,
      },
    };

    const note: InboxMessage = { ...SAID, text: "" };

    const edit = chatAnswerShown({
      askThread: [resolvedAsk, note],
      resolve: { key: ASK.id, id: note.id, closer: ADA, note, at: 2_000 },
      message: {},
    })?.edit;

    assert(edit !== undefined);
    const picked = { ...edit.answered.draft, choices: ["Wait"] };

    expect(answerEditSaves(edit, edit.answered.draft, "")).toBe(false);
    expect(answerEditSaves(edit, picked, "")).toBe(true);
    expect(answerEdited(edit, picked, "")).toEqual({
      ask: ASK.id,
      reply: INBOX_REPLY.CHOSE,
      choices: ["Wait"],
    });
    expect(answerEdited(edit, edit.answered.draft, "Handled it myself.")).toBe(undefined);
  });

  it("keeps both resolve lines when two asks on one item are resolved without notes", () => {
    const firstAsk: InboxMessage = {
      ...ASK,
      id: "0b0e0f0a-0000-4000-8000-000000000011",
      createdAt: 1_000,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "First" }, { label: "Skip" }],
        status: INBOX_ASK_STATUS.WITHDRAWN,
        withdrawnBy: ADA.userId,
        withdrawnAt: 2_000,
      },
    };

    const secondAsk: InboxMessage = {
      ...ASK,
      id: "0b0e0f0a-0000-4000-8000-000000000012",
      createdAt: 3_000,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Second" }, { label: "Skip" }],
        status: INBOX_ASK_STATUS.WITHDRAWN,
        withdrawnBy: ADA.userId,
        withdrawnAt: 4_000,
      },
    };

    const asked = chatThreadAsk(
      { ...WITHDRAWN_ITEM, status: INBOX_STATUS.CLOSED, closedBy: ADA, settledAt: 4_000 },
      [firstAsk, secondAsk],
    );

    expect(asked.resolves.map(({ id, key }) => ({ id, key }))).toEqual([
      { id: firstAsk.id, key: firstAsk.id },
      { id: secondAsk.id, key: secondAsk.id },
    ]);
  });
});

describe("a Manager thread's feed card lines", () => {
  const root = chatRow(ASK_ROW, { createdAt: 500 });

  const lineOf = (lines: ReturnType<typeof feedThreadLines>) =>
    lines.map((line) =>
      line.kind === CHAT_THREAD_LINE.CHAT || line.kind === CHAT_THREAD_LINE.INBOX
        ? { kind: line.kind, id: line.message.id }
        : { kind: line.kind },
    );

  it("draws a member's pick from the ask's thread when the feed read left its chat row out", () => {
    const lines = feedThreadLines({ root, replies: [], replyCount: 0 }, [root], [ANSWERED]);

    expect(lineOf(lines)).toEqual([
      { kind: CHAT_THREAD_LINE.CHAT, id: ASK_ROW },
      { kind: CHAT_THREAD_LINE.INBOX, id: SAID.id },
    ]);
  });

  it("draws a resolve with no chat row as its own line", () => {
    const lines = feedThreadLines({ root, replies: [], replyCount: 0 }, [root], [RESOLVED]);

    expect(lineOf(lines)).toEqual([
      { kind: CHAT_THREAD_LINE.CHAT, id: ASK_ROW },
      { kind: CHAT_THREAD_LINE.RESOLVED },
    ]);
  });

  it("leaves out an Inbox reply that answers nothing once a newer chat reply stands", () => {
    const later = chatRow(REPLY, { threadRoot: ASK_ROW, createdAt: 3_000 });

    const lines = feedThreadLines(
      { root, replies: [later], replyCount: 1 },
      [root, later],
      [{ item: { key: ASK_ROW }, thread: [ASK, SAID], resolves: [] }],
    );

    expect(lineOf(lines)).toEqual([
      { kind: CHAT_THREAD_LINE.CHAT, id: ASK_ROW },
      { kind: CHAT_THREAD_LINE.CHAT, id: REPLY },
    ]);
  });
});

describe("pending thread replies in chatRowThreadReplies", () => {
  const pending = {
    clientKey: "client-key-1",
    sentAt: 5_000,
    sentBy: ADA.userId,
    authorName: ADA.name,
  };

  it("adds pending replies onto count, lastAt, and repliers, deduplicates once confirmed, and drops refused sends", () => {
    expect(chatRowThreadReplies([], [], undefined, [pending])).toEqual({
      count: 1,
      lastAt: 5_000,
      repliers: [{ kind: MANAGER_CHAT_AUTHOR.PERSON, userId: ADA.userId, name: ADA.name }],
    });

    const confirmed = chatRow("c41d7a22", {
      clientKey: pending.clientKey,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: ADA.userId,
      authorName: ADA.name,
      createdAt: 5_100,
    });

    expect(chatRowThreadReplies([confirmed], [], undefined, [pending])).toEqual({
      count: 1,
      lastAt: 5_100,
      repliers: [{ kind: MANAGER_CHAT_AUTHOR.PERSON, userId: ADA.userId, name: ADA.name }],
    });

    expect(
      chatRowThreadReplies([], [], undefined, [{ ...pending, refused: { failure: "unanswered" } }]),
    ).toEqual({
      count: 0,
      lastAt: undefined,
      repliers: [],
    });
  });

  it("layers a pending reply onto an older thread's summary without duplicating an existing replier", () => {
    const summary: ManagerChatThreadSummary = {
      count: 2,
      lastAt: 2_000,
      repliers: [
        { kind: MANAGER_CHAT_AUTHOR.PERSON, userId: ADA.userId, name: ADA.name, firstAt: 1_000 },
      ],
      asked: [],
    };

    expect(chatRowThreadReplies([], [], summary, [pending])).toEqual({
      count: 3,
      lastAt: 5_000,
      repliers: [{ kind: MANAGER_CHAT_AUTHOR.PERSON, userId: ADA.userId, name: ADA.name }],
    });
  });
});

describe("the words a thread box leaves at an ask", () => {
  const answered: InboxItem = {
    ...WITHDRAWN_ITEM,
    status: INBOX_STATUS.OPEN,
    thread: [
      { ...ASK, ask: { type: INBOX_ASK.DECIDE, options: [], status: INBOX_ASK_STATUS.ANSWERED } },
      { ...SAID, answers: ANSWERS },
    ],
  };

  it("count as sent once the member sent those very words there", () => {
    expect(chatWordsSent(answered, `${SAID.text}\n`)).toBe(true);
    expect(chatWordsSent(inboxItemOfRow(inboxRowOf(answered)), SAID.text)).toBe(true);
  });

  it.each([
    { said: "other words, though the ask was answered", words: "Also check the dark theme." },
    { said: "nothing", words: "  " },
  ])("stay unsent when they are $said", ({ words }) => {
    expect(chatWordsSent(answered, words)).toBe(false);
  });

  it("stay unsent when only the agent said them", () => {
    const item: InboxItem = { ...WITHDRAWN_ITEM, thread: [ASK] };

    expect(chatWordsSent(item, ASK.text)).toBe(false);
  });
});

describe("mergedChatThreadAsks and digest answeredAsk fallback", () => {
  const multiAsk: InboxMessage = {
    ...ASK,
    ask: {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Alpha" }, { label: "Beta" }, { label: "Gamma" }],
      multiple: true,
      status: INBOX_ASK_STATUS.ANSWERED,
    },
  };

  const multiAnswers = { ask: ASK.id, reply: INBOX_REPLY.CHOSE, choices: ["Alpha"] };
  const replyMessage: InboxMessage = { ...SAID, answers: multiAnswers };

  it("includes settled asks that arrive only in threadAsks so all original options stay shown", () => {
    const settledItem: InboxItem = {
      ...WITHDRAWN_ITEM,
      status: INBOX_STATUS.ANSWERED,
      revision: 2,
      thread: [multiAsk, replyMessage],
    };

    const merged = mergedChatThreadAsks(
      new Map(),
      [settledItem],
      WITHDRAWN_ITEM.agentId,
      () => undefined,
    );

    expect(merged).toHaveLength(1);
    const first = merged[0];

    expect(first?.messageId).toBe(ASK_ROW);
    expect(first?.messages).toEqual([multiAsk, replyMessage]);

    const shown =
      first === undefined
        ? undefined
        : chatAnswerShown({
            askItem: first.row,
            askThread: first.messages,
            message: { answers: multiAnswers },
          });

    expect(shown?.ask?.ask).toEqual(multiAsk.ask);
    expect(shown?.ask?.draft.choices).toEqual(["Alpha"]);
  });

  it("overlays newer optimistic row digest updates onto full threadAsks history", () => {
    const openAsk: InboxMessage = {
      ...ASK,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Alpha" }, { label: "Beta" }],
        multiple: true,
        status: INBOX_ASK_STATUS.OPEN,
      },
    };

    const fullItem: InboxItem = {
      ...WITHDRAWN_ITEM,
      status: INBOX_STATUS.OPEN,
      revision: 1,
      thread: [openAsk],
    };

    const optimisticRow = inboxRowOf({
      ...fullItem,
      status: INBOX_STATUS.CLOSED,
      closedBy: ADA,
      settledAt: 3_000,
      thread: [
        {
          ...openAsk,
          ask: {
            type: INBOX_ASK.DECIDE,
            options: [{ label: "Alpha" }, { label: "Beta" }],
            multiple: true,
            status: INBOX_ASK_STATUS.WITHDRAWN,
            withdrawnBy: ADA.userId,
            withdrawnAt: 3_000,
          },
        },
      ],
    });

    const merged = mergedChatThreadAsks(
      new Map([[ASK_ROW, optimisticRow]]),
      [fullItem],
      WITHDRAWN_ITEM.agentId,
      () => undefined,
    );

    expect(merged[0]?.row.status).toBe(INBOX_STATUS.CLOSED);
    expect(merged[0]?.messages[0]?.ask?.status).toBe(INBOX_ASK_STATUS.WITHDRAWN);
  });

  it("recovers the full original ask from digest.answeredAsk when askThread is a truncated tail", () => {
    const truncatedTail: readonly InboxMessage[] = [replyMessage];

    const row = inboxRowOf({
      ...WITHDRAWN_ITEM,
      status: INBOX_STATUS.ANSWERED,
      thread: [multiAsk, replyMessage],
    });

    const picked = chatAnswerShown({
      askItem: { id: row.id, title: row.title, digest: row.digest },
      askThread: truncatedTail,
      message: { answers: multiAnswers },
    });

    expect(picked?.ask?.ask).toEqual(multiAsk.ask);
    expect(picked?.ask?.draft.choices).toEqual(["Alpha"]);

    const wordsOnly = { ask: ASK.id, reply: INBOX_REPLY.ANSWERED };

    const wordsRow = inboxRowOf({
      ...WITHDRAWN_ITEM,
      status: INBOX_STATUS.ANSWERED,
      thread: [multiAsk, { ...SAID, answers: wordsOnly }],
    });

    const folded = chatAnswerShown({
      askItem: { id: wordsRow.id, title: wordsRow.title, digest: wordsRow.digest },
      askThread: [{ ...SAID, answers: wordsOnly }],
      message: { answers: wordsOnly },
    });

    expect(folded?.ask).toMatchObject({ ask: multiAsk.ask, folded: true });
  });
});
