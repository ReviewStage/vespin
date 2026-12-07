import { describe, expect, it } from "vitest";
import { INBOX_MESSAGE_AUTHOR, INBOX_REPLY, type InboxMessage } from "./inbox-wire.js";
import { CHAT_THREAD_LINE, type ChatThreadAsk, chatThreadLines } from "./manager-chat-ask.js";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";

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
      said: "a resolve's note",
      asks: RESOLVED,
      row: { inboxMessageId: SAID.id },
      drawn: { kind: CHAT_THREAD_LINE.CHAT, askThread: undefined, resolve: RESOLVED.resolves[0] },
    },
  ])(
    "draws $said once, as the member's chat row, with no Inbox line beside it",
    ({ asks, row, drawn }) => {
      const reply = chatRow("f2b8d415", {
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
