import { describe, expect, test } from "vitest";
import { inboxRowOf } from "./inbox-digest.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";
import { LINK_DESTINATION, linkOf } from "./link-grammar.js";
import { pageAskOf, pageAskRowOf } from "./page-ask.js";

const READER = "reader-1";
const TASK_ID = "33333333-3333-4333-8333-333333333333";
const PAGE_ID = "44444444-4444-4444-8444-444444444444";
const AGENT_ID = "66666666-6666-4666-8666-666666666666";
const ITEM_A = "a1111111-1111-4111-8111-111111111111";
const ITEM_B = "b2222222-2222-4222-8222-222222222222";
const MESSAGE_A = "a3333333-3333-4333-8333-333333333333";
const MESSAGE_B = "b4444444-4444-4444-8444-444444444444";

const pageLink = (pageId: string) =>
  linkOf({ kind: LINK_DESTINATION.PAGE, taskId: TASK_ID, pageId }, "stage");

function itemOf(id: string, message: InboxMessage, overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    id,
    agentId: AGENT_ID,
    key: `key-${id}`,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Pick a header",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    waitsOn: { userId: READER, name: "Reader" },
    postedAt: 1_000,
    updatedAt: 1_000,
    thread: [message],
    ...overrides,
  };
}

function rowOf(...asked: Parameters<typeof itemOf>) {
  return inboxRowOf(itemOf(...asked));
}

function askMessage(id: string, text: string): InboxMessage {
  return {
    id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text,
    createdAt: 1_000,
    ask: {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Ship" }, { label: "Hold" }],
      status: INBOX_ASK_STATUS.OPEN,
    },
  };
}

describe("pageAskRowOf", () => {
  const first = rowOf(ITEM_A, askMessage(MESSAGE_A, `See ${pageLink(PAGE_ID)}.`));
  const second = rowOf(ITEM_B, askMessage(MESSAGE_B, `Also ${pageLink(PAGE_ID)}.`));

  test("returns the unique open ask row referring to the page", () => {
    expect(pageAskRowOf({ rows: [first], pageId: PAGE_ID, readerId: READER })?.id).toBe(ITEM_A);
  });

  test("suppresses ambiguous matches unless chosen disambiguates them", () => {
    expect(
      pageAskRowOf({ rows: [first, second], pageId: PAGE_ID, readerId: READER }),
    ).toBeUndefined();
    expect(
      pageAskRowOf({ rows: [first, second], pageId: PAGE_ID, readerId: READER, chosen: ITEM_B })
        ?.id,
    ).toBe(ITEM_B);
  });

  test("drops settled or non-reader rows", () => {
    const settled = rowOf(ITEM_A, askMessage(MESSAGE_A, `See ${pageLink(PAGE_ID)}.`), {
      status: INBOX_STATUS.CLOSED,
    });

    const forOther = rowOf(ITEM_B, askMessage(MESSAGE_B, `See ${pageLink(PAGE_ID)}.`), {
      waitsOn: { userId: "someone-else", name: "Someone" },
    });

    expect(
      pageAskRowOf({ rows: [settled, forOther], pageId: PAGE_ID, readerId: READER }),
    ).toBeUndefined();
  });
});

test("pageAskOf keeps the copy still asking when a later copy of the same item is closed", () => {
  const message = askMessage(MESSAGE_A, `See ${pageLink(PAGE_ID)}.`);
  const open = itemOf(ITEM_A, message);
  const closed = itemOf(ITEM_A, message, { status: INBOX_STATUS.CLOSED });

  expect(pageAskOf({ items: [open, closed], pageId: PAGE_ID, readerId: READER })).toBe(open);
});
