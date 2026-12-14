import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OPTION_MEDIA,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import { describe, expect, test } from "vitest";
import { chatMessageIn, pageAskOf, threadAskOf } from "./page-ask.js";

const READER = "reader-1";
const TASK_ID = "33333333-3333-4333-8333-333333333333";
const PAGE_ID = "44444444-4444-4444-8444-444444444444";
const OTHER_PAGE_ID = "55555555-5555-4555-8555-555555555555";
const AGENT_ID = "66666666-6666-4666-8666-666666666666";

const pageLink = (pageId: string) =>
  linkOf({ kind: LINK_DESTINATION.PAGE, taskId: TASK_ID, pageId }, "stage");

function askMessage(id: string, text: string, overrides: Partial<InboxMessage> = {}): InboxMessage {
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
    ...overrides,
  };
}

function item(id: string, message: InboxMessage, overrides: Partial<InboxItem> = {}): InboxItem {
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

const ITEM_A = "a1111111-1111-4111-8111-111111111111";
const ITEM_B = "b2222222-2222-4222-8222-222222222222";
const MESSAGE_A = "a3333333-3333-4333-8333-333333333333";
const MESSAGE_B = "b4444444-4444-4444-8444-444444444444";

const linking = item(
  ITEM_A,
  askMessage(MESSAGE_A, `Which header? See [the page](${pageLink(PAGE_ID)}).`),
);

describe("pageAskOf", () => {
  test("finds the one open ask whose message links the page", () => {
    expect(pageAskOf({ items: [linking], pageId: PAGE_ID, readerId: READER })?.id).toBe(ITEM_A);
  });

  test("finds an ask that shows the page as an option's media", () => {
    const showing = item(
      ITEM_B,
      askMessage(MESSAGE_B, "Which header?", {
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [
            {
              label: "Dense",
              media: [
                {
                  type: INBOX_OPTION_MEDIA.PAGE,
                  pageId: PAGE_ID,
                  version: 2,
                  title: "Dense header",
                  place: { taskId: TASK_ID },
                },
              ],
            },
            { label: "Airy" },
          ],
          status: INBOX_ASK_STATUS.OPEN,
        },
      }),
    );

    expect(pageAskOf({ items: [showing], pageId: PAGE_ID, readerId: READER })?.id).toBe(ITEM_B);
  });

  test("finds a bare page link that ends a sentence", () => {
    const bare = item(ITEM_B, askMessage(MESSAGE_B, `Which header? See ${pageLink(PAGE_ID)}.`));

    expect(pageAskOf({ items: [bare], pageId: PAGE_ID, readerId: READER })?.id).toBe(ITEM_B);
  });

  test("names nothing for a page no open ask refers to", () => {
    expect(pageAskOf({ items: [linking], pageId: OTHER_PAGE_ID, readerId: READER })).toBe(
      undefined,
    );
  });

  test("never guesses between two open asks on the same page", () => {
    const another = item(ITEM_B, askMessage(MESSAGE_B, `Also: ${pageLink(PAGE_ID)}`));

    expect(pageAskOf({ items: [linking, another], pageId: PAGE_ID, readerId: READER })).toBe(
      undefined,
    );
  });

  test("an ask chosen where the page was opened settles two asks on the same page", () => {
    const another = item(ITEM_B, askMessage(MESSAGE_B, `Also: ${pageLink(PAGE_ID)}`));

    expect(
      pageAskOf({ items: [linking, another], pageId: PAGE_ID, readerId: READER, chosen: ITEM_B })
        ?.id,
    ).toBe(ITEM_B);
  });

  test("a chosen ask that does not refer to the page is not shown on it", () => {
    const elsewhere = item(ITEM_B, askMessage(MESSAGE_B, `See ${pageLink(OTHER_PAGE_ID)}`));

    expect(
      pageAskOf({ items: [linking, elsewhere], pageId: PAGE_ID, readerId: READER, chosen: ITEM_B })
        ?.id,
    ).toBe(ITEM_A);
  });

  test("drops the ask once it is answered or the thread is closed", () => {
    const answered = item(
      ITEM_A,
      askMessage(MESSAGE_A, `See ${pageLink(PAGE_ID)}`, {
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Ship" }, { label: "Hold" }],
          status: INBOX_ASK_STATUS.ANSWERED,
        },
      }),
    );

    const closed = item(ITEM_B, askMessage(MESSAGE_B, `See ${pageLink(PAGE_ID)}`), {
      status: INBOX_STATUS.CLOSED,
    });

    expect(pageAskOf({ items: [answered, closed], pageId: PAGE_ID, readerId: READER })).toBe(
      undefined,
    );
  });

  test("leaves an ask waiting on someone else off the reader's page", () => {
    expect(pageAskOf({ items: [linking], pageId: PAGE_ID, readerId: "someone-else" })).toBe(
      undefined,
    );
  });
});

describe("threadAskOf", () => {
  const ROOT = "c5555555";
  const REPLY = "d6666666";

  test("finds the ask a Manager thread's reply asks, not only its root", () => {
    const asked = item(ITEM_B, askMessage(REPLY, "Which header?"), { key: REPLY });

    expect(threadAskOf({ items: [asked], managerId: AGENT_ID, messageIds: [ROOT, REPLY] })).toBe(
      ITEM_B,
    );
  });

  test("prefers the latest ask in the thread", () => {
    const earlier = item(ITEM_A, askMessage(ROOT, "First?"), { key: ROOT });
    const later = item(ITEM_B, askMessage(REPLY, "Second?"), { key: REPLY });

    expect(
      threadAskOf({ items: [earlier, later], managerId: AGENT_ID, messageIds: [ROOT, REPLY] }),
    ).toBe(ITEM_B);
  });
});

describe("chatMessageIn", () => {
  const OTHER_MANAGER = "77777777-7777-4777-8777-777777777777";

  const said = (id: string, agentId = AGENT_ID): ManagerThreadMessage => ({
    id,
    seq: 1,
    clientKey: id,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Chief of Staff",
    text: id,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: 1,
    editedAt: null,
    agentId,
  });

  const thread = (
    agentId: string,
    root: ManagerThreadMessage,
    askedEarlier: readonly ManagerThreadMessage[],
    replies: readonly ManagerThreadMessage[],
  ): ManagerThreadView => ({
    agentId,
    rootId: root.id,
    rootSeq: root.seq,
    latestSeq: root.seq,
    replyCount: replies.length,
    managerTitle: null,
    managerFace: null,
    lastActivityAt: root.createdAt,
    unread: false,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root,
    replies,
    askedEarlier,
  });

  test("finds the Manager's asking message among a thread's root, earlier asks, and replies", () => {
    const threads = [
      thread(OTHER_MANAGER, said(MESSAGE_A, OTHER_MANAGER), [], []),
      thread(AGENT_ID, said("root"), [said(MESSAGE_A)], [said(MESSAGE_B)]),
    ];

    expect(chatMessageIn(threads, AGENT_ID, MESSAGE_A)?.agentId).toBe(AGENT_ID);
    expect(chatMessageIn(threads, AGENT_ID, MESSAGE_B)?.text).toBe(MESSAGE_B);
    expect(chatMessageIn(threads, AGENT_ID, "root")?.text).toBe("root");
    expect(chatMessageIn(threads, AGENT_ID, "elsewhere")).toBeUndefined();
  });
});
