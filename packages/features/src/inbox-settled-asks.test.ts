import { assert, describe, expect, it } from "vitest";
import { picksNone, withPicks } from "./inbox-draft.js";
import {
  answerEdited,
  answerEditOf,
  inboxHeldAsks,
  threadAnsweredAsk,
} from "./inbox-settled-asks.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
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
    "draws $name answered in the member's own words whole on its own message, never on the answer",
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
      expect(inboxHeldAsks(thread).get(ASK_ID)).toEqual(ask);
    },
  );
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
