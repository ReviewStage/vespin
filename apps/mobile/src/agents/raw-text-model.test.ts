import { inboxRowOf } from "@repo/features/inbox-digest";
import { SETTLED_SAID } from "@repo/features/inbox-list-model";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { EDIT_HISTORY_READ } from "@repo/features/manager-chat-view";
import { RAW_TEXT_WORDS } from "@repo/features/raw-text";
import { expect, test } from "vitest";
import { chatRawMessage, inboxRawMessage, offersRawText, rawTextLook } from "./raw-text-model.js";

const SAID: ManagerChatLiveMessage = {
  id: "message-1",
  seq: 1,
  clientKey: "key-1",
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Release manager",
  text: "Ship **without** it?",
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 1,
  editedAt: null,
};

const DECIDE = {
  type: "decide",
  options: [{ label: "Ship", detail: "Tonight." }],
  recommended: "Ship",
  status: "open",
} as const;

const ASKING: InboxMessage = {
  id: "00000000-0000-4000-8000-000000000003",
  author: INBOX_MESSAGE_AUTHOR.AGENT,
  text: "Ship without the audit log?",
  createdAt: 2,
  ask: DECIDE,
};

const ITEM: InboxItem = {
  id: "00000000-0000-4000-8000-000000000001",
  agentId: "00000000-0000-4000-8000-000000000002",
  key: SAID.id,
  revision: 1,
  version: 1,
  title: "Ship?",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  postedAt: 1,
  updatedAt: 2,
  thread: [ASKING],
};

const ASKS = [{ item: inboxRowOf(ITEM), thread: [ASKING], resolves: [] }];

const READING = { state: EDIT_HISTORY_READ.READING } as const;

test("a chat message's raw text holds its own words and the ask it carries", () => {
  const raw = chatRawMessage({ messageId: SAID.id, inbox: undefined }, [SAID], ASKS);

  expect(raw).toMatchObject({ text: SAID.text, ask: { ask: DECIDE }, versioned: undefined });
});

test("only an edited chat message reads its earlier versions", () => {
  const edited = { ...SAID, editedAt: 9 };

  expect(chatRawMessage({ messageId: SAID.id, inbox: undefined }, [edited], [])?.versioned).toEqual(
    { messageId: SAID.id, editedAt: 9 },
  );
});

test("an Inbox message drawn in a chat thread is read from its ask's thread", () => {
  const inbox = { itemId: ITEM.id, messageId: ASKING.id };

  expect(chatRawMessage({ messageId: ASKING.id, inbox }, [SAID], ASKS)).toEqual(
    inboxRawMessage([ASKING], ASKING.id),
  );
});

test("a message no longer held has no raw text", () => {
  expect(chatRawMessage({ messageId: "gone", inbox: undefined }, [SAID], ASKS)).toBe(undefined);
  expect(inboxRawMessage([ASKING], "gone")).toBe(undefined);
});

test("earlier versions follow the text once read, and a failed read says so", () => {
  const raw = { text: "third", versioned: { messageId: SAID.id, editedAt: 9 } };
  const text = { title: RAW_TEXT_WORDS.TEXT, text: "third" };

  expect(rawTextLook(raw, READING)).toEqual({ blocks: [text], problem: undefined });

  expect(
    rawTextLook(raw, {
      state: EDIT_HISTORY_READ.READ,
      versions: [
        { text: "second", writtenAt: 2 },
        { text: "first", writtenAt: 1 },
      ],
    }),
  ).toEqual({
    blocks: [text, { title: "Version 2", text: "second" }, { title: "Version 1", text: "first" }],
    problem: undefined,
  });

  expect(rawTextLook(raw, { state: EDIT_HISTORY_READ.FAILED })).toEqual({
    blocks: [text],
    problem: RAW_TEXT_WORDS.VERSIONS_UNREAD,
  });
});

test("a message never edited shows no problem while its versions go unread", () => {
  expect(rawTextLook({ text: "once", versioned: undefined }, READING).problem).toBe(undefined);
});

test("a resolution offers raw text only where someone left a note", () => {
  const resolved = {
    inbox: { itemId: ITEM.id, messageId: ASKING.id },
    settled: SETTLED_SAID.RESOLVED,
  };

  expect(offersRawText({ ...resolved, words: "" }, false)).toBe(false);
  expect(offersRawText({ ...resolved, words: "Ship it." }, false)).toBe(true);
});
