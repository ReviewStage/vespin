/**
 * inbox-feed-model.test.ts -- the Inbox feed's entries and order: a Manager's ask folded into its chat thread, an agent the reader started that failed, what needs the reader, an order that holds while the reader stays, and the place each thread's links read under.
 */

import { describe, expect, it } from "vitest";
import { AGENT_STATUS } from "./agent-wire.js";
import { type InboxRow, inboxDigestOf } from "./inbox-digest.js";
import {
  FEED_ENTRY,
  FEED_LIST,
  FEED_NEED,
  type FeedAgent,
  feedEntryRead,
  feedListed,
  feedNeedsYouCount,
  feedOrder,
  feedThreadPlace,
  feedUnreadCount,
  feedUnreads,
  inboxFeedEntries,
  itemMessageReminder,
  managerThreadReason,
  threadAskStanding,
  threadMessageReminder,
} from "./inbox-feed-model.js";
import type { InboxAgentHolder } from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxMessage,
} from "./inbox-wire.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";
import type { ManagerThreadMessage, ManagerThreadView } from "./manager-threads-live.js";

const READER = "user-ada";
const MANAGER = "agent-manager";
const CODER = "agent-coder";
const ROOT = "0a1b2c3d";
const NOW = 100_000;

const HOLDER: InboxAgentHolder = {
  agent: {
    id: CODER,
    name: "Build invitations",
    model: "claude-opus-5-5",
    workspaceId: "workspace-1",
    repository: null,
  },
};

function item(id: string, fields: Partial<InboxRow> = {}): InboxRow {
  return {
    digest: inboxDigestOf([]),
    id,
    agentId: CODER,
    key: id,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: id,
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    postedAt: 1_000,
    updatedAt: 1_000,
    ...fields,
  };
}

function message(id: string, threadRoot: string | null, createdAt: number): ManagerThreadMessage {
  return {
    agentId: MANAGER,
    id,
    seq: createdAt,
    clientKey: id,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: id,
    attachments: [],
    threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt,
    editedAt: null,
    reactions: [],
  };
}

function thread(fields: Partial<ManagerThreadView> = {}): ManagerThreadView {
  return {
    agentId: MANAGER,
    rootId: ROOT,
    rootSeq: 7,
    latestSeq: 9,
    replyCount: 1,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: 5_000,
    unread: false,
    readThrough: 5_000,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root: message(ROOT, null, 4_000),
    replies: [message("1a2b3c4d", ROOT, 5_000)],
    askedEarlier: [],
    ...fields,
  };
}

function failedAgent(fields: Partial<FeedAgent> = {}): FeedAgent {
  return {
    id: "agent-failed",
    taskId: "task-1",
    title: "Wire usage alerts",
    status: AGENT_STATUS.FAILED,
    startedBy: { userId: READER, name: "Ada" },
    settledAt: 3_000,
    readThrough: 2_000,
    ...fields,
  };
}

describe("inboxFeedEntries", () => {
  // An older reply asking stands past the latest replies a thread's row draws, carried for its ask alone.
  const OLDER = "0f1e2d3c";

  it.each([
    { by: "its root", key: ROOT },
    { by: "an older reply the read carries for it", key: OLDER },
  ])(
    "folds a Manager's ask keyed by $by into its thread, one entry, unread as the ask is",
    ({ key }) => {
      const ask = item("ask", { agentId: MANAGER, key, unread: true, updatedAt: 6_000 });

      const entries = inboxFeedEntries({
        groups: [{ holder: { agent: { ...HOLDER.agent, id: MANAGER } }, items: [ask] }],
        threads: [thread({ askedEarlier: [message(OLDER, ROOT, 4_500)] })],
        agents: [],
        readerId: READER,
        now: NOW,
      });

      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        kind: FEED_ENTRY.MANAGER_THREAD,
        activityAt: 6_000,
        unread: true,
        asks: [{ item: { id: "ask" } }],
      });
    },
  );

  it("says the earliest reminder still ahead among a Manager's thread and the asks folded into it, which asks' reminders came due, and that the thread's own did not", () => {
    const ask = item("ask", { agentId: MANAGER, key: ROOT, remindAt: NOW + 9_000 });
    const due = item("due", { agentId: MANAGER, key: "1a2b3c4d", remindAt: NOW - 1_000 });

    const [entry] = inboxFeedEntries({
      groups: [{ holder: { agent: { ...HOLDER.agent, id: MANAGER } }, items: [ask, due] }],
      threads: [thread({ remindAt: NOW + 20_000, remindThrough: 5_000 })],
      agents: [],
      readerId: READER,
      now: NOW,
    });

    expect(entry).toMatchObject({
      remindAt: NOW + 9_000,
      due: true,
      dueAt: NOW - 1_000,
      dueAsks: [{ itemId: "due", dueAt: NOW - 1_000 }],
    });
  });

  it("lists an agent the reader started that failed, unread past their read mark, and none a teammate started", () => {
    const entries = inboxFeedEntries({
      groups: [],
      threads: [],
      agents: [
        failedAgent(),
        failedAgent({ id: "agent-teammate", startedBy: { userId: "user-grace", name: "Grace" } }),
      ],
      readerId: READER,
      now: NOW,
    });

    expect(entries).toEqual([
      expect.objectContaining({
        kind: FEED_ENTRY.AGENT_FAILED,
        key: "agent-failed",
        activityAt: 3_000,
        unread: true,
      }),
    ]);
  });

  it("reads a thread whose reminder came due as unread and active then, until the reader reads it after", () => {
    const due = thread({ remindAt: 9_000, remindThrough: 5_000 });

    const read = thread({ remindAt: 9_000, remindThrough: 5_000, readThrough: 9_500 });

    const entryOf = (each: ManagerThreadView) =>
      inboxFeedEntries({ groups: [], threads: [each], agents: [], readerId: READER, now: NOW })[0];

    expect(entryOf(due)).toMatchObject({
      activityAt: 9_000,
      unread: true,
      due: true,
      dueAt: 9_000,
    });
    expect(entryOf(read)).toMatchObject({ unread: false, due: false });
    expect(entryOf(read)).not.toHaveProperty("dueAt");
  });
});

describe("feedEntryRead", () => {
  it("reads a card past its reminders come due, the thread's own and an ask's, and leaves one still ahead standing", () => {
    const due = item("due", { agentId: MANAGER, key: ROOT, remindAt: NOW - 1_000 });
    const later = item("later", { agentId: MANAGER, key: "1a2b3c4d", remindAt: NOW + 9_000 });

    const [entry] = inboxFeedEntries({
      groups: [{ holder: { agent: { ...HOLDER.agent, id: MANAGER } }, items: [due, later] }],
      threads: [thread({ remindAt: 9_000, remindThrough: 5_000 })],
      agents: [],
      readerId: READER,
      now: NOW,
    });

    if (entry === undefined) throw new Error("The thread lists no entry.");
    const read = feedEntryRead(entry);

    expect(read.mark).toEqual({ agentId: MANAGER, thread: ROOT });
    expect(read.dueItems.map(({ item: { id }, dueAt }) => ({ id, dueAt }))).toEqual([
      { id: "due", dueAt: NOW - 1_000 },
    ]);
  });
});

describe("feedNeedsYouCount", () => {
  const ADA_LINK = `[@Ada](https://vespin.dev/stage/person/${READER})`;

  function agentPost(id: string, fields: Partial<InboxMessage> = {}): InboxMessage {
    return { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text: id, createdAt: 2_000, ...fields };
  }

  it("counts an ask waiting on the reader and an unread mention of them, each card once, and no plain unread reply", () => {
    // A task thread whose open ask waits on the reader, read or not.
    const asking = agentPost("asking", {
      ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
    });

    const ask = item("ask", {
      waitsOn: { userId: READER, name: "Ada" },
      digest: inboxDigestOf([asking]),
    });

    // A task thread with a plain unread reply, and a Manager thread whose unread reply is someone else's words, neither of which mentions the reader.
    const reply = item("reply", { unread: true, digest: inboxDigestOf([agentPost("update")]) });
    const quiet = thread({ unread: true, readThrough: 4_500 });

    // A Manager thread whose unread reply mentions the reader, and another whose mention they already read.
    const mentionReply = {
      ...message("2b3c4d5e", "9f8e7d6c", 6_000),
      text: `${ADA_LINK} can you look?`,
    };

    const mention = thread({
      rootId: "9f8e7d6c",
      rootSeq: 11,
      unread: true,
      root: message("9f8e7d6c", null, 4_000),
      replies: [mentionReply],
    });

    const readMention = thread({
      rootId: "8e7d6c5b",
      rootSeq: 13,
      root: message("8e7d6c5b", null, 4_000),
      replies: [{ ...message("3c4d5e6f", "8e7d6c5b", 4_500), text: ADA_LINK }],
    });

    const entries = inboxFeedEntries({
      groups: [{ holder: HOLDER, items: [ask, reply] }],
      threads: [quiet, mention, readMention],
      agents: [],
      readerId: READER,
      now: NOW,
    });

    expect(feedUnreadCount(entries)).toBe(3);
    expect(feedNeedsYouCount(entries)).toBe(2);
    expect(entries.filter((entry) => entry.need !== undefined)).toEqual([
      expect.objectContaining({ key: "ask", need: FEED_NEED.ASK }),
      expect.objectContaining({ key: "11", need: FEED_NEED.MENTION }),
    ]);
  });

  const reader = { userId: READER, name: "Ada" };

  const openAsk = agentPost("asking", {
    ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
  });

  const memberSaid = (id: string, text: string, userId = "user-grace"): InboxMessage => ({
    id,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    member: { userId, name: userId },
    text,
    createdAt: 3_000,
  });

  it("counts none of a Manager thread the reader put off with Remind me, the ask folded into it included", () => {
    const ask = item("ask", {
      agentId: MANAGER,
      key: ROOT,
      waitsOn: reader,
      digest: inboxDigestOf([openAsk]),
    });

    const [entry] = inboxFeedEntries({
      groups: [{ holder: { agent: { ...HOLDER.agent, id: MANAGER } }, items: [ask] }],
      threads: [thread({ remindAt: NOW + 9_000, remindThrough: 5_000 })],
      agents: [],
      readerId: READER,
      now: NOW,
    });

    expect(entry?.need).toBeUndefined();
  });

  it("counts no mention the reader put off with a reminder still ahead, though it reads unread", () => {
    const mention = item("mention", {
      unread: true,
      remindAt: NOW + 9_000,
      digest: inboxDigestOf([memberSaid("mention", `${ADA_LINK} can you look?`)]),
    });

    const entries = inboxFeedEntries({
      groups: [{ holder: HOLDER, items: [mention] }],
      threads: [],
      agents: [],
      readerId: READER,
      now: NOW,
    });

    expect(feedNeedsYouCount(entries)).toBe(0);
  });

  it("counts no mention a plain reply came after, which the reader may have read", () => {
    const replied = item("replied", {
      unread: true,
      digest: inboxDigestOf([
        memberSaid("mention", `${ADA_LINK} can you look?`),
        agentPost("update"),
      ]),
    });

    const entries = inboxFeedEntries({
      groups: [{ holder: HOLDER, items: [replied] }],
      threads: [],
      agents: [],
      readerId: READER,
      now: NOW,
    });

    expect(feedNeedsYouCount(entries)).toBe(0);
  });
});

describe("threadAskStanding", () => {
  it("says a thread with an ask still open is not answered, whatever an earlier ask of it was", () => {
    const answered = item("answered", {
      status: INBOX_STATUS.ANSWERED,
      waitsOn: { userId: READER, name: "Ada" },
    });

    // Note that the reader wrote last on the open ask, so it is its agent's turn and waits on no one.
    const agentsTurn = item("open", {
      waitsOn: { userId: READER, name: "Ada" },
      digest: inboxDigestOf([
        {
          id: "asking",
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          text: "Approve?",
          createdAt: 2_000,
          ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
        },
        {
          id: "asked",
          author: INBOX_MESSAGE_AUTHOR.MEMBER,
          member: { userId: READER, name: "Ada" },
          text: "Which one?",
          createdAt: 3_000,
        },
      ]),
    });

    expect(threadAskStanding([answered, agentsTurn], READER, NOW)).toBeUndefined();
  });

  it("says a thread whose ask a member resolved without an answer is resolved", () => {
    const resolved = item("resolved", {
      status: INBOX_STATUS.CLOSED,
      closedBy: { userId: READER, name: "Ada" },
    });

    expect(managerThreadReason(undefined, [resolved], READER, NOW)).toEqual({
      words: "Resolved",
      needsReader: false,
    });
  });
});

describe("a Manager thread's mention", () => {
  it("is the service's word where it says one, whichever reply mentions the reader, past the replies the row carries", () => {
    const entryOf = (each: ManagerThreadView) =>
      inboxFeedEntries({ groups: [], threads: [each], agents: [], readerId: READER, now: NOW })[0];

    expect(entryOf(thread({ unread: true, mentionsUnread: true }))?.need).toBe(FEED_NEED.MENTION);
    expect(entryOf(thread({ unread: true, mentionsUnread: false }))?.need).toBeUndefined();
  });
});

describe("the message a reminder stands on", () => {
  const REPLY = "1a2b3c4d";

  it.each([
    [
      "ahead",
      thread({ remindAt: NOW + 1, remindThrough: 5_000, remindMessageId: REPLY }),
      { messageId: REPLY, due: false, at: NOW + 1 },
    ],
    [
      "come due",
      thread({ remindAt: 9_000, remindThrough: 5_000, remindMessageId: REPLY }),
      { messageId: REPLY, due: true, at: 9_000 },
    ],
    [
      "come due and settled by the thread read after it",
      thread({ remindAt: 9_000, remindThrough: 5_000, readThrough: 9_500, remindMessageId: REPLY }),
      undefined,
    ],
    [
      "set on the thread as a whole",
      thread({ remindAt: 9_000, remindThrough: 5_000, remindMessageId: null }),
      undefined,
    ],
    [
      "ended by a change since it was set",
      thread({ remindAt: 9_000, remindThrough: 4_000, remindMessageId: REPLY }),
      undefined,
    ],
  ])("a Manager thread's reminder %s", (_, each, standing) => {
    expect(threadMessageReminder(each, NOW)).toEqual(standing);
  });

  it("reads an item's reminder come due on its message whether or not the item still carries its time, at the time its entry kept where given, and none on the item as a whole", () => {
    expect([
      itemMessageReminder(item("ahead", { remindAt: NOW + 1, remindMessageId: REPLY }), NOW),
      itemMessageReminder(item("came-back", { remindMessageId: REPLY }), NOW),
      itemMessageReminder(item("came-back", { remindMessageId: REPLY }), NOW, NOW - 1),
      itemMessageReminder(item("whole", { remindAt: NOW - 1 }), NOW),
    ]).toEqual([
      { messageId: REPLY, due: false, at: NOW + 1 },
      { messageId: REPLY, due: true },
      { messageId: REPLY, due: true, at: NOW - 1 },
      undefined,
    ]);
  });
});

describe("feedOrder", () => {
  const entry = (key: string, activityAt: number, due = false) => ({
    key,
    activityAt,
    unread: false,
    due,
  });

  it("lists the newest activity first as the reader comes, then holds every place, a reminder come due first and an arrival laid in by its activity", () => {
    const first = feedOrder(undefined, [entry("a", 1), entry("b", 3), entry("c", 2)]);

    expect(first.entries.map((each) => each.key)).toEqual(["b", "c", "a"]);

    // Note that `a` was written on in place and stays put, `c`'s reminder came due, `d` was posted since, and `e` came in with a read that landed late.
    const next = feedOrder(first.order, [
      entry("a", 9),
      entry("b", 3),
      entry("c", 2, true),
      entry("d", 10),
      entry("e", 0),
    ]);

    expect(next.entries.map((each) => each.key)).toEqual(["c", "d", "b", "a", "e"]);

    const after = feedOrder(next.order, [entry("a", 9), entry("b", 3), entry("c", 2, true)]);

    expect(after.entries.map((each) => each.key)).toEqual(["c", "b", "a"]);
  });
});

describe("feedUnreads", () => {
  it("keeps an entry read while Unreads stands", () => {
    const unread = { key: "a", activityAt: 1, unread: true, due: false };
    const shown = feedUnreads([unread, { key: "b", activityAt: 2, unread: false, due: false }], []);
    expect(shown.entries.map((each) => each.key)).toEqual(["a"]);

    const read = feedUnreads([{ ...unread, unread: false }], shown.held);
    expect(read.entries.map((each) => each.key)).toEqual(["a"]);
  });
});

describe("feedListed", () => {
  it("lists what needs the reader under Needs you, read or not, and keeps one answered while it stands", () => {
    const settled = { key: "a", activityAt: 1, unread: false, due: false };
    const asking = { ...settled, need: FEED_NEED.ASK };
    const unread = { key: "b", activityAt: 2, unread: true, due: false };
    const shown = feedListed([asking, unread], FEED_LIST.NEEDS_YOU, []);
    expect(shown.entries.map((each) => each.key)).toEqual(["a"]);

    const answered = feedListed([settled, unread], FEED_LIST.NEEDS_YOU, shown.held);
    expect(answered.entries.map((each) => each.key)).toEqual(["a"]);
  });
});

describe("feedThreadPlace", () => {
  it("reads a task thread's links under what holds it and a Manager thread's under the Manager's own, none before the Manager is listed", () => {
    const coder = { agent: { ...HOLDER.agent, repository: "acme/relay" } };

    const entries = inboxFeedEntries({
      groups: [{ holder: coder, items: [item("notice", { updatedAt: 2_000 })] }],
      threads: [thread()],
      agents: [],
      readerId: READER,
      now: NOW,
    });

    const manager = { workspaceId: "workspace-2", repository: "acme/ledger" };

    const places = Object.fromEntries(
      entries.flatMap((entry) =>
        entry.kind === FEED_ENTRY.AGENT_FAILED
          ? []
          : [[entry.kind, [feedThreadPlace(entry, manager), feedThreadPlace(entry, undefined)]]],
      ),
    );

    expect(places).toEqual({
      [FEED_ENTRY.MANAGER_THREAD]: [
        { workspaceId: "workspace-2", repository: "acme/ledger" },
        undefined,
      ],
      [FEED_ENTRY.TASK_THREAD]: [
        { workspaceId: "workspace-1", repository: "acme/relay" },
        { workspaceId: "workspace-1", repository: "acme/relay" },
      ],
    });
  });
});
