import { describe, expect, it } from "vitest";
import { CHIEF_STARTERS, chiefChatFresh, starterDraft } from "./chief-welcome.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";

const said = (authorKind: (typeof MANAGER_CHAT_AUTHOR)[keyof typeof MANAGER_CHAT_AUTHOR]) => ({
  message: { authorKind },
});

const [FIX, EXPLAIN, REVIEW] = CHIEF_STARTERS;

if (FIX === undefined || EXPLAIN === undefined || REVIEW === undefined) {
  throw new Error("starters missing");
}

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

describe("starterDraft", () => {
  it("fills an empty box and swaps one starter for another", () => {
    expect(starterDraft("  ", FIX)).toBe(FIX.words);
    expect(starterDraft(FIX.words, EXPLAIN)).toBe(EXPLAIN.words);
  });

  it("keeps what the member wrote above the starter, swapping only the starter", () => {
    const once = starterDraft("  Context first.\n\n", EXPLAIN);

    expect(once).toBe(`  Context first.\n\n${EXPLAIN.words}`);
    expect(starterDraft(once, REVIEW)).toBe(`  Context first.\n\n${REVIEW.words}`);
    expect(starterDraft(starterDraft(once, REVIEW), REVIEW)).toBe(
      `  Context first.\n\n${REVIEW.words}`,
    );
  });

  it("keeps words the member typed after a starter", () => {
    const typed = `${FIX.words}the login page hangs`;

    expect(starterDraft(typed, REVIEW)).toBe(`${typed}\n\n${REVIEW.words}`);
  });
});
