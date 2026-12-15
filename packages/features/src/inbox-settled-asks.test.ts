import { assert, describe, expect, it } from "vitest";
import { picksNone, withPicks } from "./inbox-draft.js";
import {
  answerEdited,
  answerEditOf,
  digestAskedBefore,
  inboxAnsweredInWords,
  inboxAskCardFiles,
  inboxResolvedNoteAsks,
  inboxSetAsideAsks,
  shownSettledAnswer,
  threadAnsweredAsk,
  threadAnsweredInWords,
  threadResolvedAsk,
} from "./inbox-settled-asks.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OPTION_MEDIA,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxMessage,
  type InboxReadAsk,
} from "./inbox-wire.js";

const ASK_ID = "0b0e0f0a-0000-4000-8000-000000000001";

const DECIDE_ASK: InboxReadAsk = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Merge now" }, { label: "Wait" }],
  status: INBOX_ASK_STATUS.ANSWERED,
};

const ASKED: InboxMessage = {
  id: ASK_ID,
  author: INBOX_MESSAGE_AUTHOR.AGENT,
  text: "Merge #128 now?",
  createdAt: 0,
};

const DECIDE_THREAD: readonly InboxMessage[] = [{ ...ASKED, ask: DECIDE_ASK }];

describe("threadAnsweredAsk", () => {
  it.each<{ name: string; answers: InboxAnswers; ask: object; draft: object }>([
    {
      name: "picks",
      answers: { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Compact", "Floating"] },
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Compact" }, { label: "Floating" }],
        multiple: true,
      },
      draft: { choices: ["Compact", "Floating"] },
    },
    {
      name: "form values",
      answers: {
        ask: ASK_ID,
        reply: INBOX_REPLY.SUBMITTED,
        values: [
          { label: "Invites a day", value: 20 },
          { label: "Email the sender", value: true },
        ],
      },
      ask: {
        type: INBOX_ASK.ANSWER,
        fields: [
          { type: INBOX_FIELD.NUMBER, label: "Invites a day" },
          { type: INBOX_FIELD.BOOLEAN, label: "Email the sender" },
        ],
      },
      draft: {
        values: [
          { label: "Invites a day", value: 20 },
          { label: "Email the sender", value: true },
        ],
      },
    },
  ])("draws the $name of an answer whose ask is not loaded", ({ answers, ask, draft }) => {
    const answered = threadAnsweredAsk([], answers);

    expect(answered?.ask).toMatchObject(ask);
    expect(answered?.draft).toMatchObject(draft);
  });

  it("leaves a checklist whose ask is not loaded to its stamp, since its steps are unknown", () => {
    expect(threadAnsweredAsk([], { ask: ASK_ID, reply: INBOX_REPLY.DONE, steps: [0, 2] })).toBe(
      undefined,
    );
  });

  it.each<{ name: string; ask: InboxReadAsk }>([
    { name: "a decide", ask: DECIDE_ASK },
    {
      name: "a to-do with no steps",
      ask: { type: INBOX_ASK.DO, steps: [], status: INBOX_ASK_STATUS.ANSWERED },
    },
  ])(
    "draws $name answered in the member's own words whole and unpicked on the answer, not under its own message",
    ({ ask }) => {
      const answers: InboxAnswers = { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED };

      const thread: readonly InboxMessage[] = [
        { ...ASKED, ask },
        {
          id: "0b0e0f0a-0000-4000-8000-000000000002",
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          text: "Neither, wait for the next release.",
          answers,
          createdAt: 1,
        },
      ];

      expect(threadAnsweredAsk(thread, answers)).toBe(undefined);
      expect(threadAnsweredInWords(thread, answers)?.ask).toEqual(ask);
      expect(threadAnsweredInWords(thread, answers)?.draft).toMatchObject({
        choices: [],
        values: [],
      });
      expect(inboxSetAsideAsks(thread).has(ASK_ID)).toBe(false);
      expect(inboxAnsweredInWords(thread).get("0b0e0f0a-0000-4000-8000-000000000002")?.ask).toEqual(
        ask,
      );
    },
  );
});

describe("threadResolvedAsk and inboxSetAsideAsks", () => {
  const RESOLVED_ASK: InboxReadAsk = {
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Approve" }, { label: "Request changes" }],
    status: INBOX_ASK_STATUS.WITHDRAWN,
    withdrawnBy: "user-ada",
    withdrawnAt: 2_000,
  };

  const WITHDRAWN_ASK: InboxReadAsk = {
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Approve" }, { label: "Request changes" }],
    status: INBOX_ASK_STATUS.WITHDRAWN,
    withdrawnReason: "No longer needed.",
    withdrawnAt: 2_000,
  };

  const REPLACED_ASK: InboxReadAsk = {
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Approve" }, { label: "Request changes" }],
    status: INBOX_ASK_STATUS.REPLACED,
  };

  it("places a resolved-without-answer ask on the resolve line and never on the agent's message", () => {
    const thread: readonly InboxMessage[] = [{ ...ASKED, ask: RESOLVED_ASK }];

    expect(inboxSetAsideAsks(thread).has(ASK_ID)).toBe(false);
    expect(threadResolvedAsk(thread, ASK_ID)).toEqual(RESOLVED_ASK);
  });

  it("maps a resolve note to the resolved ask", () => {
    const note: InboxMessage = {
      id: "0b0e0f0a-0000-4000-8000-000000000003",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      text: "Handled manually.",
      member: { userId: "user-ada", name: "Ada Lovelace" },
      createdAt: 2_000,
    };

    const thread: readonly InboxMessage[] = [{ ...ASKED, ask: RESOLVED_ASK }, note];

    const resolved = inboxResolvedNoteAsks(
      {
        id: "8a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a2b",
        agentId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
        key: "a3c9e1f4",
        revision: 1,
        version: 1,
        title: "Review PR",
        needsReply: false,
        status: INBOX_STATUS.CLOSED,
        closedBy: { userId: "user-ada", name: "Ada Lovelace" },
        settledAt: 2_000,
        postedAt: 0,
        updatedAt: 2_000,
        thread,
      },
      thread,
    );

    expect(resolved.get(note.id)).toEqual(RESOLVED_ASK);
  });

  it("keeps agent-withdrawn and replaced asks set aside on the agent's message", () => {
    const withdrawnThread: readonly InboxMessage[] = [{ ...ASKED, ask: WITHDRAWN_ASK }];
    const replacedThread: readonly InboxMessage[] = [{ ...ASKED, ask: REPLACED_ASK }];

    expect(inboxSetAsideAsks(withdrawnThread).get(ASK_ID)).toEqual(WITHDRAWN_ASK);
    expect(threadResolvedAsk(withdrawnThread, ASK_ID)).toBe(undefined);
    expect(inboxSetAsideAsks(replacedThread).get(ASK_ID)).toEqual(REPLACED_ASK);
    expect(threadResolvedAsk(replacedThread, ASK_ID)).toBe(undefined);
  });
});

describe("answerEdited", () => {
  it("sends new picks, and nothing when the picks stand as they were", () => {
    const answers: InboxAnswers = { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] };
    const edit = answerEditOf(DECIDE_THREAD, answers);

    assert(edit !== undefined);

    expect(answerEdited(edit, { ...edit.answered.draft, choices: ["Wait"] }, "")).toMatchObject({
      reply: INBOX_REPLY.CHOSE,
      choices: ["Wait"],
    });
    expect(answerEdited(edit, edit.answered.draft, "Merge it")).toBe(undefined);
  });

  it("adds a pick to an answer sent in words alone", () => {
    const answers: InboxAnswers = { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED };
    const edit = answerEditOf(DECIDE_THREAD, answers);

    assert(edit !== undefined);
    expect(answerEdited(edit, { ...edit.answered.draft, choices: ["Wait"] }, "Next week")).toEqual({
      ask: ASK_ID,
      reply: INBOX_REPLY.CHOSE,
      choices: ["Wait"],
    });
  });

  it("keeps the picks when only the words are cleared", () => {
    const answers: InboxAnswers = { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] };
    const edit = answerEditOf(DECIDE_THREAD, answers);

    assert(edit !== undefined);
    expect(answerEdited(edit, edit.answered.draft, "")).toEqual(answers);
  });

  it("leaves None of these unpicked when the last named pick is cleared", () => {
    const answers: InboxAnswers = { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] };
    const edit = answerEditOf(DECIDE_THREAD, answers);

    assert(edit !== undefined);
    expect(picksNone(withPicks(edit.answered.draft, []))).toBe(false);
  });

  it("sends no answer for a words-only edit of a form stored out of field order", () => {
    const answers: InboxAnswers = {
      ask: ASK_ID,
      reply: INBOX_REPLY.SUBMITTED,
      values: [
        { label: "Email the sender", value: true },
        { label: "Invites a day", value: 20 },
      ],
    };

    const thread: readonly InboxMessage[] = [
      {
        id: ASK_ID,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "How many invites a day?",
        ask: {
          type: INBOX_ASK.ANSWER,
          fields: [
            { type: INBOX_FIELD.NUMBER, label: "Invites a day" },
            { type: INBOX_FIELD.BOOLEAN, label: "Email the sender" },
            { type: INBOX_FIELD.BOOLEAN, label: "Copy the admins" },
          ],
          status: INBOX_ASK_STATUS.ANSWERED,
        },
        createdAt: 0,
      },
    ];

    const edit = answerEditOf(thread, answers);

    assert(edit !== undefined);
    expect(answerEdited(edit, edit.answered.draft, "Twenty is plenty")).toBe(undefined);
  });
});

describe("inboxAskCardFiles", () => {
  it("fetches a withdrawn ask's option files beside the open ask's, since both draw as cards", () => {
    const withdrawnFile = "0b0e0f0a-0000-4000-8000-0000000000f1";
    const openFile = "0b0e0f0a-0000-4000-8000-0000000000f2";

    const pictured = (attachmentId: string, status: InboxReadAsk["status"]): InboxReadAsk => ({
      type: INBOX_ASK.DECIDE,
      options: [
        {
          label: "This one",
          media: [{ type: INBOX_OPTION_MEDIA.FILE, attachmentId, mediaType: "image/png" }],
        },
        { label: "Neither" },
      ],
      status,
    });

    const files = inboxAskCardFiles({
      id: "8a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a2b",
      agentId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
      key: "a3c9e1f4",
      revision: 1,
      version: 1,
      title: "Pick a header",
      needsReply: true,
      status: INBOX_STATUS.OPEN,
      postedAt: 0,
      updatedAt: 1,
      thread: [
        { ...ASKED, ask: pictured(withdrawnFile, INBOX_ASK_STATUS.WITHDRAWN) },
        {
          ...ASKED,
          id: "0b0e0f0a-0000-4000-8000-000000000002",
          createdAt: 1,
          ask: pictured(openFile, INBOX_ASK_STATUS.OPEN),
        },
      ],
    });

    expect(new Set(files.map((file) => file.attachmentId))).toEqual(
      new Set([withdrawnFile, openFile]),
    );
  });
});

describe("shownSettledAnswer", () => {
  it("picks structured answer first, then words-only folded, then resolved note folded", () => {
    const picked = {
      ask: DECIDE_ASK,
      draft: { choices: ["Merge now"], values: [], note: "", attachments: [] },
    };

    const inWords = {
      ask: DECIDE_ASK,
      draft: { choices: [], values: [], note: "", attachments: [] },
    };

    expect(shownSettledAnswer(picked, inWords, DECIDE_ASK)).toEqual(picked);
    expect(shownSettledAnswer(undefined, inWords, DECIDE_ASK)).toEqual({
      ...inWords,
      folded: true,
    });
    expect(shownSettledAnswer(undefined, undefined, DECIDE_ASK)).toEqual({
      ask: DECIDE_ASK,
      draft: { choices: [], values: [], note: "", attachments: [] },
      folded: true,
    });
    expect(shownSettledAnswer(undefined, undefined, undefined)).toBe(undefined);
  });
});

describe("digestAskedBefore", () => {
  it("supplies the original ask to threadAnsweredAsk and threadAnsweredInWords when the tail truncated it", () => {
    const answers: InboxAnswers = { ask: ASK_ID, reply: INBOX_REPLY.ANSWERED };

    const reply: InboxMessage = {
      id: "0b0e0f0a-0000-4000-8000-000000000002",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      text: "Let's revisit tomorrow",
      answers,
      createdAt: 2,
    };

    const askedBefore = digestAskedBefore({ tail: [reply], answeredAsk: DECIDE_ASK });

    expect(threadAnsweredInWords([reply], answers, askedBefore)?.ask).toEqual(DECIDE_ASK);

    const picked: InboxAnswers = { ask: ASK_ID, reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] };

    const pickedBefore = digestAskedBefore({
      tail: [{ ...reply, answers: picked }],
      answeredAsk: DECIDE_ASK,
    });

    expect(threadAnsweredAsk([{ ...reply, answers: picked }], picked, pickedBefore)?.ask).toEqual(
      DECIDE_ASK,
    );
  });
});
