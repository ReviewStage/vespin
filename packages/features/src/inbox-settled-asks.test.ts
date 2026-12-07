import { describe, expect, it } from "vitest";
import { threadAnsweredAsk } from "./inbox-settled-asks.js";
import { INBOX_ASK, INBOX_FIELD, INBOX_REPLY, type InboxAnswers } from "./inbox-wire.js";

const ASK_ID = "0b0e0f0a-0000-4000-8000-000000000001";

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
});
