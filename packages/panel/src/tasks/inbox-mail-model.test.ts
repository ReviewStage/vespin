import {
  DECK_START,
  deckCards,
  deckHandled,
  deckView,
  EMPTY_INBOX_DECK,
} from "@repo/features/inbox-deck-model";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { inboxFeedEntries } from "@repo/features/inbox-feed-model";
import { inboxLatestMarkdown, inboxMemberName } from "@repo/features/inbox-list-model";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxAskStatus,
  type InboxMessage,
  type InboxStatus,
} from "@repo/features/inbox-wire";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { threadViewOf } from "@repo/host/thread-view";
import { describe, expect, it } from "vitest";
import { messageRow, THREADS_MANAGER, threadRow } from "../testing/manager-threads.js";
import {
  MAIL_LATEST,
  MAIL_START,
  MAIL_STEP,
  mailChatWriter,
  mailHeld,
  mailHoldOf,
  mailLatest,
  mailListed,
  mailPicked,
  mailPickOf,
  mailStep,
} from "./inbox-mail-model.js";

function threads(...keys: readonly string[]): readonly { readonly key: string }[] {
  return keys.map((key) => ({ key }));
}

describe("mailPicked", () => {
  it("opens no thread until the reader picks one", () => {
    const { current, at } = mailPicked(threads("a", "b", "c"), MAIL_START);

    expect(current).toBeUndefined();
    expect(at).toBe(-1);
  });

  it("keeps the picked thread when a new one lands above it", () => {
    const pick = mailPickOf(threads("a", "b", "c"), "b") ?? MAIL_START;
    const { current, at } = mailPicked(threads("new", "a", "b", "c"), pick);

    expect(current?.key).toBe("b");
    expect(at).toBe(2);
  });

  it("opens nothing once the picked thread leaves the list", () => {
    const pick = mailPickOf(threads("a", "b", "c"), "b") ?? MAIL_START;
    const { current, at } = mailPicked(threads("new", "a", "c"), pick);

    expect(current).toBeUndefined();
    expect(at).toBe(-1);
  });

  it("picks nothing in an empty Inbox", () => {
    expect(mailPicked([], MAIL_START).current).toBeUndefined();
  });
});

describe("mailStep", () => {
  it("steps down and up through the list and stops at either end", () => {
    const list = threads("a", "b", "c");
    const first = mailStep(list, MAIL_START, MAIL_STEP.NEXT);

    expect(first?.key).toBe("a");

    const down = mailStep(list, first ?? MAIL_START, MAIL_STEP.NEXT);

    expect(down?.key).toBe("b");

    const last = mailStep(list, down ?? MAIL_START, MAIL_STEP.NEXT);

    expect(last?.key).toBe("c");
    expect(mailStep(list, last ?? MAIL_START, MAIL_STEP.NEXT)).toBeUndefined();
    expect(mailStep(list, last ?? MAIL_START, MAIL_STEP.PREVIOUS)?.key).toBe("b");
    expect(mailStep(list, MAIL_START, MAIL_STEP.PREVIOUS)).toBeUndefined();
  });

  it("does not step in an empty Inbox", () => {
    expect(mailStep([], MAIL_START, MAIL_STEP.NEXT)).toBeUndefined();
  });
});

describe("mailHeld", () => {
  const dated = (key: string, activityAt: number) => ({ key, activityAt });
  const listed = [dated("a", 30), dated("b", 20), dated("c", 20), dated("d", 10)];
  const stays = () => false;

  it("keeps the picked thread at its place, ahead of a thread tied with it, once it leaves the list", () => {
    const hold = mailHoldOf(undefined, listed, listed, { key: "b" });
    const answered = [dated("a", 30), dated("b", 40), dated("c", 20), dated("d", 10)];
    const left = [dated("a", 30), dated("c", 20), dated("d", 10)];

    expect(mailHeld(left, answered, hold, stays).map(({ key }) => key)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("holds a thread that already left the list when it is picked again, as Back to it does", () => {
    const left = [dated("a", 30), dated("c", 20), dated("d", 10)];
    const hold = mailHoldOf(undefined, left, listed, { key: "b" });

    expect(mailHeld(left, listed, hold, stays).map(({ key }) => key)).toEqual(["a", "b", "c", "d"]);
  });

  it("lets the picked thread go once it is deleted or put off", () => {
    const hold = mailHoldOf(undefined, listed, listed, { key: "b" });
    const left = [dated("a", 30), dated("c", 20), dated("d", 10)];

    expect(mailHeld(left, left, hold, stays)).toEqual(left);
    expect(mailHeld(left, listed, hold, (item) => item.key === "b")).toEqual(left);
  });
});

describe("mailLatest", () => {
  const reader = { userId: "user-reader", name: "Reader" };
  const askId = "5d8f0c4e-1b7a-4f6e-9c2d-3a8b7e1f0c55";
  const pictures = { ...messageRow("pictures", 3, "root"), text: "Before and after pictures" };
  const thread = threadViewOf(threadRow("root", [messageRow("plan", 2, "root"), pictures]));
  const nameOf = (member: typeof reader | undefined) => inboxMemberName(member, reader.userId);

  function asked(status: InboxAskStatus): InboxMessage {
    return {
      id: askId,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Before and after pictures",
      createdAt: pictures.createdAt,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Approve to merge" }, { label: "Request changes" }],
        status,
      },
    };
  }

  function askItem(status: InboxStatus, thread: readonly InboxMessage[]) {
    return inboxRowOf({
      id: "item-merge",
      agentId: THREADS_MANAGER,
      key: "item-merge",
      revision: thread.length,
      version: INBOX_WIRE_VERSION,
      title: "Approve to merge?",
      needsReply: false,
      status,
      postedAt: pictures.createdAt,
      updatedAt: Math.max(...thread.map((message) => message.createdAt)),
      thread,
    });
  }

  const answered = askItem(INBOX_STATUS.ANSWERED, [
    asked(INBOX_ASK_STATUS.ANSWERED),
    {
      id: "answer",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: reader,
      text: "",
      createdAt: pictures.createdAt + 1,
      answers: { ask: askId, reply: INBOX_REPLY.CHOSE, choices: ["Approve to merge"] },
    },
  ]);

  it("previews the reader's answer to an ask, not the agent's message before it", () => {
    const latest = mailLatest({ thread, asks: [{ holder: "manager", item: answered }] });

    expect(latest.kind === MAIL_LATEST.ASK && inboxLatestMarkdown(latest.item, nameOf).words).toBe(
      "You: Approve to merge",
    );
  });

  it("previews the agent's follow-up on an ask still open, not the ask's options again", () => {
    const followUp = {
      id: "follow-up",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "Checks just went green, too.",
      createdAt: pictures.createdAt + 2,
    };

    const open = askItem(INBOX_STATUS.OPEN, [asked(INBOX_ASK_STATUS.OPEN), followUp]);
    const latest = mailLatest({ thread, asks: [{ holder: "manager", item: open }] });

    expect(latest.kind === MAIL_LATEST.ASK && inboxLatestMarkdown(latest.item, nameOf).words).toBe(
      followUp.text,
    );
  });

  it("previews a newer chat reply after the answer, written by the reader as You", () => {
    const later = {
      ...messageRow("thanks", 9, "root"),
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      userId: reader.userId,
      name: reader.name,
      createdAt: pictures.createdAt + 5,
    };

    const replied = threadViewOf(threadRow("root", [pictures, later]));
    const latest = mailLatest({ thread: replied, asks: [{ holder: "manager", item: answered }] });

    expect(latest.kind === MAIL_LATEST.CHAT && latest.message.text).toBe(later.text);
    expect(latest.kind === MAIL_LATEST.CHAT && mailChatWriter(latest.message, reader.userId)).toBe(
      "You",
    );
  });
});

describe("mailListed", () => {
  const now = 1_900_000_000_000;

  const chat = (key: string, rootSeq: number, fields: Partial<ManagerThreadView>) => ({
    ...threadViewOf(threadRow(key, [messageRow(`${key}-reply`, rootSeq + 1, key)])),
    rootSeq,
    unread: false,
    ...fields,
  });

  const item = (id: string) =>
    inboxRowOf({
      id,
      agentId: "agent-builder",
      key: id,
      revision: 1,
      version: INBOX_WIRE_VERSION,
      title: "Invitations shipped",
      needsReply: false,
      status: INBOX_STATUS.CLOSED,
      postedAt: 1,
      updatedAt: 1,
      thread: [
        { id: `${id}-said`, author: INBOX_MESSAGE_AUTHOR.AGENT, text: "Shipped.", createdAt: 1 },
      ],
    });

  const pinnedTask = {
    id: "task-pinned",
    workspaceId: "workspace-personal",
    name: "Teammate invitations",
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    pinnedAt: 3,
  };

  const chats = [
    chat("pinned", 10, { pinned: true }),
    chat("read", 20, { pinned: false }),
    chat("unread", 30, { pinned: false, unread: true, markedUnread: true }),
    chat("later", 40, { pinned: true, unread: true, remindAt: now + 1 }),
  ];

  const cardsOf = (threadsHeld: readonly ManagerThreadView[]) =>
    deckCards(
      inboxFeedEntries({
        groups: [{ holder: { task: pinnedTask }, items: [item("item-pinned")] }],
        threads: threadsHeld,
        agents: [],
        readerId: "user-reader",
        now,
      }),
    );

  it("lists unread threads newest first, a pinned one at its own time and none once read or put off", () => {
    const unreadPinned = chat("unread-pinned", 25, {
      pinned: true,
      unread: true,
      markedUnread: true,
    });

    const shown = cardsOf([...chats, unreadPinned]).toSorted(
      (one, other) => other.activityAt - one.activityAt,
    );

    const view = deckView(EMPTY_INBOX_DECK, shown, DECK_START, now);

    expect(mailListed(shown, view).map(({ key }) => key)).toEqual(["30", "25"]);
  });

  it("lets a pinned thread go once it is done", () => {
    const pinned = cardsOf([
      chat("pinned", 10, { pinned: true, unread: true, markedUnread: true }),
    ]).find(({ key }) => key === "10");

    if (pinned === undefined) throw new Error("the pinned thread has no card");
    const open = deckView(EMPTY_INBOX_DECK, [pinned], DECK_START, now);
    const done = deckView(deckHandled(open.deck, pinned), [pinned], DECK_START, now);

    expect(mailListed([pinned], open)).toEqual([pinned]);
    expect(mailListed([pinned], done)).toEqual([]);
  });
});
