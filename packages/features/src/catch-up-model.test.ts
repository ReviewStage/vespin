import { describe, expect, it } from "vitest";
import { catchUpDraft, catchUpNewFrom } from "./catch-up-model.js";
import { EMPTY_INBOX_DRAFT } from "./inbox-draft.js";
import type { InboxKnownAsk } from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  type InboxMessage,
} from "./inbox-wire.js";

const READER = "reader-1";

const said = (id: string, createdAt: number, userId?: string): InboxMessage =>
  userId === undefined
    ? { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text: id, createdAt }
    : {
        id,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId, name: userId },
        text: id,
        createdAt,
      };

describe("catchUpNewFrom", () => {
  const thread = [said("asked", 10), said("mine", 30, READER), said("answered", 40)];

  it("marks the first message after the read mark that the reader did not write", () => {
    expect(catchUpNewFrom({ thread, unread: true, readThrough: 20 }, READER)).toBe("answered");
  });

  it("marks nothing on a thread already read", () => {
    expect(catchUpNewFrom({ thread, unread: false, readThrough: 20 }, READER)).toBeUndefined();
  });
});

describe("catchUpDraft", () => {
  const decide = (multiple: boolean): InboxKnownAsk => ({
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Cut it now" }, { label: "Wait" }, { label: "Ask Ada" }],
    multiple,
    recommended: "Cut it now",
    recommendations: ["Cut it now", "Ask Ada"],
    status: INBOX_ASK_STATUS.OPEN,
  });

  it.each([
    { multiple: false, picked: ["Cut it now"] },
    { multiple: true, picked: ["Cut it now", "Ask Ada"] },
  ])("picks the recommended options of a decide (multiple: $multiple)", ({ multiple, picked }) => {
    expect(catchUpDraft(decide(multiple), EMPTY_INBOX_DRAFT).choices).toEqual(picked);
  });

  it("leaves a pick the reader already made", () => {
    const draft = { ...EMPTY_INBOX_DRAFT, choices: ["Wait"] };

    expect(catchUpDraft(decide(false), draft)).toBe(draft);
  });

  it("fills a field with its recommended value", () => {
    const ask: InboxKnownAsk = {
      type: INBOX_ASK.ANSWER,
      fields: [
        { type: INBOX_FIELD.SELECT, label: "Region", options: ["us", "eu"], recommended: "eu" },
        { type: INBOX_FIELD.TEXT, label: "Why" },
      ],
      status: INBOX_ASK_STATUS.OPEN,
    };

    expect(catchUpDraft(ask, EMPTY_INBOX_DRAFT).values).toEqual([{ label: "Region", value: "eu" }]);
  });
});
