import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { describe, expect, it } from "vitest";
import {
  CHIEF_START_SHOWN,
  chiefAsks,
  chiefChatFresh,
  chiefStartShown,
} from "./chief-welcome-model.js";

const said = (authorKind: (typeof MANAGER_CHAT_AUTHOR)[keyof typeof MANAGER_CHAT_AUTHOR]) => ({
  message: { authorKind },
});

describe("chiefChatFresh", () => {
  it("stays fresh while only the Chief of Staff has spoken", () => {
    expect(chiefChatFresh([said(MANAGER_CHAT_AUTHOR.AGENT)], 0, 0)).toBe(true);
  });

  it("is no longer fresh once the member has written, replied in a thread, or is sending", () => {
    expect(
      chiefChatFresh([said(MANAGER_CHAT_AUTHOR.AGENT), said(MANAGER_CHAT_AUTHOR.PERSON)], 0, 0),
    ).toBe(false);
    expect(chiefChatFresh([said(MANAGER_CHAT_AUTHOR.AGENT)], 0, 1)).toBe(false);
    expect(chiefChatFresh([said(MANAGER_CHAT_AUTHOR.AGENT)], 1, 0)).toBe(false);
  });

  it("is not fresh while the member's threads are unread", () => {
    expect(chiefChatFresh([said(MANAGER_CHAT_AUTHOR.AGENT)], 0, undefined)).toBe(false);
  });
});

const SET_UP = {
  managersLeft: false,
  environmentLeft: false,
  agentLeft: false,
  repositoryLeft: false,
  empty: false,
};

describe("chiefStartShown", () => {
  it("shows the checklist while setup is left, even after the member has written", () => {
    const left = { ...SET_UP, environmentLeft: true, written: true };

    expect(chiefStartShown(left)).toBe(CHIEF_START_SHOWN.CHECKLIST);
  });

  it("offers the team only with no managers and an empty chat, whatever else is left", () => {
    const first = { ...SET_UP, managersLeft: true, empty: true, written: false };

    expect(chiefStartShown(first)).toBe(CHIEF_START_SHOWN.HIRE);
    expect(chiefStartShown({ ...first, environmentLeft: undefined, agentLeft: true })).toBe(
      CHIEF_START_SHOWN.HIRE,
    );
    expect(chiefStartShown({ ...first, managersLeft: false })).not.toBe(CHIEF_START_SHOWN.HIRE);
    expect(chiefStartShown({ ...first, managersLeft: undefined })).not.toBe(CHIEF_START_SHOWN.HIRE);
    expect(chiefStartShown({ ...first, empty: false })).not.toBe(CHIEF_START_SHOWN.HIRE);
  });

  it("offers the asks once set up, until the member writes", () => {
    const ready = { ...SET_UP, written: false };

    expect(chiefStartShown(ready)).toBe(CHIEF_START_SHOWN.ASKS);
    expect(chiefStartShown({ ...ready, written: true })).toBe(CHIEF_START_SHOWN.NONE);
  });

  it("shows nothing while setup is still being read", () => {
    expect(chiefStartShown({ ...SET_UP, managersLeft: undefined, written: false })).toBe(
      CHIEF_START_SHOWN.NONE,
    );
  });
});

describe("chiefAsks", () => {
  it("names the member's own repositories in the asks it fills", () => {
    const words = chiefAsks(["ada/relay", "ada/ledger"]).map((ask) => ask.words);

    expect(words).toContain(
      "Split ada/relay's open issues into tasks and start agents on the top 3.",
    );
    expect(words).toContain("When ada/ledger's main goes red, start an agent to fix it.");
  });
});
