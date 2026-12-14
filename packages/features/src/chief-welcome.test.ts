import { describe, expect, it } from "vitest";
import {
  CHIEF_START_SHOWN,
  chiefAsks,
  chiefChatFresh,
  chiefStartShown,
  setupDoneCount,
} from "./chief-welcome.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";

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

describe("chiefStartShown", () => {
  it("shows the checklist while setup is left, even after the member has written", () => {
    const left = { agentLeft: false, repositoryLeft: true, written: true };

    expect(chiefStartShown(left)).toBe(CHIEF_START_SHOWN.CHECKLIST);
    expect(setupDoneCount(left)).toBe(2);
  });

  it("offers the asks once set up, until the member writes", () => {
    const ready = { agentLeft: false, repositoryLeft: false, written: false };

    expect(chiefStartShown(ready)).toBe(CHIEF_START_SHOWN.ASKS);
    expect(chiefStartShown({ ...ready, written: true })).toBe(CHIEF_START_SHOWN.NONE);
  });

  it("shows nothing while setup is still being read", () => {
    expect(chiefStartShown({ agentLeft: undefined, repositoryLeft: false, written: false })).toBe(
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
