import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { expect, test } from "vitest";
import { itemAsk, rawTextBlocks, rawVersionBlocks } from "./raw-text.js";

const DECIDE = {
  type: "decide",
  options: [{ label: "Both", detail: "The sender, or any admin." }],
  recommended: "Both",
  status: "open",
} as const;

function agentMessage(id: string, text: string, createdAt: number): InboxMessage {
  return { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text, createdAt };
}

test("the raw view holds the stored text, then the ask with whom it is addressed to", () => {
  const addressedTo = { userId: "user-1", name: "Ada" };

  expect(
    rawTextBlocks({
      text: "See [@Teammate invitations](https://vespin.dev/acme/task/42).",
      ask: { ask: DECIDE, addressedTo },
    }),
  ).toEqual([
    { title: "Text", text: "See [@Teammate invitations](https://vespin.dev/acme/task/42)." },
    { title: "Ask", text: JSON.stringify({ addressedTo, ask: DECIDE }, null, 2) },
  ]);
});

test("a message carrying no ask shows its text alone", () => {
  expect(rawTextBlocks({ text: "Done.", ask: {} })).toEqual([{ title: "Text", text: "Done." }]);
});

test("a chat message's ask is the latest ask in its item, not every message in the thread", () => {
  const later = { ...DECIDE, recommended: "Any admin" } as const;

  const item: InboxItem = {
    id: "00000000-0000-4000-8000-000000000001",
    agentId: "00000000-0000-4000-8000-000000000002",
    key: "chat-message",
    revision: 1,
    version: 1,
    title: "Who can withdraw an invite?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    postedAt: 1,
    updatedAt: 3,
    thread: [
      { ...agentMessage("00000000-0000-4000-8000-000000000003", "First", 1), ask: DECIDE },
      agentMessage("00000000-0000-4000-8000-000000000004", "A note", 2),
      { ...agentMessage("00000000-0000-4000-8000-000000000005", "Again", 3), ask: later },
    ],
  };

  expect(itemAsk(item)?.ask).toEqual(later);
});

test("earlier versions arrive newest first and are numbered from the original", () => {
  expect(
    rawVersionBlocks([
      { text: "second", writtenAt: 2 },
      { text: "first", writtenAt: 1 },
    ]),
  ).toEqual([
    { title: "Version 2", text: "second" },
    { title: "Version 1", text: "first" },
  ]);
});
