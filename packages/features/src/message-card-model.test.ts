import { expect, test } from "vitest";
import { LINK_DESTINATION } from "./link-grammar.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";
import { messageCardSource, quoteRereadMs } from "./message-card-model.js";
import { MESSAGE_PREVIEW_SOURCE } from "./message-preview-wire.js";

const LINKED = { agentId: "agent-1", messageId: "message-1" };
const CHAT = { sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT, sourceName: "Release" };
const THREAD = { sourceKind: MESSAGE_PREVIEW_SOURCE.THREAD, sourceName: "Merge it?" };

test("a card names where its message is, as a chip once the preview says enough", () => {
  expect(messageCardSource(LINKED, CHAT)).toEqual({ words: "Chat with Release", chip: undefined });
  expect(messageCardSource(LINKED, { ...CHAT, agentName: "Release" })).toEqual({
    words: "Chat with",
    chip: { place: { kind: LINK_DESTINATION.AGENT, agentId: "agent-1" }, label: "Release" },
  });
  expect(messageCardSource(LINKED, THREAD)).toEqual({
    words: "Thread: Merge it?",
    chip: undefined,
  });
  expect(messageCardSource(LINKED, { ...THREAD, agentName: "Release", itemId: "item-1" })).toEqual({
    words: "",
    chip: {
      place: { kind: LINK_DESTINATION.INBOX_ITEM, agentId: "agent-1", itemId: "item-1" },
      label: "Merge it?",
    },
  });
});

test("a refused quote is read again three times, a shown one never", () => {
  const refused = { failure: "not-found" };

  expect([1, 3, 4].map((answers) => quoteRereadMs(refused, answers))).toEqual([
    2_000,
    2_000,
    false,
  ]);

  const preview = {
    ...CHAT,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorName: "Release",
    at: 0,
    text: "Merge it.",
  };

  expect(quoteRereadMs({ preview }, 1)).toBe(false);
  expect(quoteRereadMs(undefined, 0)).toBe(false);
});
