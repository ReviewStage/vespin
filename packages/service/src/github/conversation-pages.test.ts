/**
 * conversation-pages.test.ts -- a pull request's conversation cut into pages: a client that names no page is answered as before, and one that reads past its cursor is answered only what is new, unless what it holds moved.
 *
 * Synthetic entries throughout.
 */

import assert from "node:assert/strict";
import { CONVERSATION_PAGE } from "@repo/features/agent-wire";
import { describe, it } from "vitest";
import { conversationPage } from "./conversation-pages.js";

/** `count` comments, the oldest first, each known by GitHub's id for it. */
function comments(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    subject: `IC_${index}`,
    threads: [],
    url: `https://github.com/acme/relay/pull/42#issuecomment-${index}`,
    body: `comment ${index}`,
  }));
}

const NEWEST = { page: CONVERSATION_PAGE.NEWEST } as const;

describe("a pull request's conversation in pages", () => {
  it("a client that names no page, as a released build, is answered the newest hundred and how many came before, with no id or cursor", () => {
    const entries = comments(130);
    const page = conversationPage(entries, 2, undefined);

    assert.deepEqual(page, { conversation: entries.slice(30), earlier: 32 });
  });

  it("asked past its cursor, a client is answered only the entries after the newest it holds", () => {
    const entries = comments(130);
    const first = conversationPage(entries, 0, NEWEST);
    const grown = [...entries, ...comments(132).slice(130)];
    const next = conversationPage(grown, 0, { ...NEWEST, cursor: first.cursor });

    assert.deepEqual(
      next.conversation.map((entry) => entry.id),
      ["IC_130", "IC_131"],
    );
    assert.equal(next.after, "IC_129");
    assert.equal(next.earlier, 30);
    assert.notEqual(next.cursor, undefined);
  });

  it("asked past its cursor where an entry it holds was edited, a client is answered the newest page whole", () => {
    const entries = comments(130);
    const first = conversationPage(entries, 0, NEWEST);

    const edited = entries.map((entry) =>
      entry.subject === "IC_100" ? { ...entry, body: "edited" } : entry,
    );

    const next = conversationPage(edited, 0, { ...NEWEST, cursor: first.cursor });

    assert.equal(next.after, undefined);
    assert.equal(next.conversation.length, 100);
    assert.equal(next.conversation.find((entry) => entry.id === "IC_100")?.body, "edited");
  });

  it("an older page is the hundred entries below the one named, and how many stand before them", () => {
    const page = conversationPage(comments(250), 0, {
      page: CONVERSATION_PAGE.OLDER,
      cursor: "IC_150",
    });

    assert.equal(page.conversation[0]?.id, "IC_50");
    assert.equal(page.conversation.at(-1)?.id, "IC_149");
    assert.equal(page.earlier, 50);
  });
});
