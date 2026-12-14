import { describe, expect, it } from "vitest";
import { CHIEF_STARTERS, chiefChatFresh, starterDraft } from "./chief-welcome.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";

const said = (authorKind: (typeof MANAGER_CHAT_AUTHOR)[keyof typeof MANAGER_CHAT_AUTHOR]) => ({
  message: { authorKind },
});

const [FIX, EXPLAIN] = CHIEF_STARTERS;

describe("chiefChatFresh", () => {
  it("stays fresh while only the Chief of Staff has spoken", () => {
    expect(chiefChatFresh([said(MANAGER_CHAT_AUTHOR.AGENT)], 0)).toBe(true);
  });

  it("is no longer fresh once the member has written or is sending", () => {
    expect(
      chiefChatFresh([said(MANAGER_CHAT_AUTHOR.AGENT), said(MANAGER_CHAT_AUTHOR.PERSON)], 0),
    ).toBe(false);
    expect(chiefChatFresh([said(MANAGER_CHAT_AUTHOR.AGENT)], 1)).toBe(false);
  });
});

describe("starterDraft", () => {
  it("fills an empty box and swaps one starter for another", () => {
    if (FIX === undefined || EXPLAIN === undefined) throw new Error("starters missing");

    expect(starterDraft("  ", FIX)).toBe(FIX.words);
    expect(starterDraft(FIX.words, EXPLAIN)).toBe(EXPLAIN.words);
  });

  it("keeps what the member wrote above the starter", () => {
    if (EXPLAIN === undefined) throw new Error("starters missing");

    expect(starterDraft("Context first.", EXPLAIN)).toBe(`Context first.\n\n${EXPLAIN.words}`);
  });
});
