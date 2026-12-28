import assert from "node:assert/strict";
import { TURN_STATUS } from "@repo/wire";
import { expect, test } from "vitest";
import { AGENT_FAILURE, AGENT_STATUS } from "./agent-wire.js";
import { type InboxRow, inboxRowOf } from "./inbox-digest.js";
import {
  agentFeedEntries,
  FEED_ENTRY,
  FEED_HANDLING,
  FEED_NEED,
  FEED_NOTHING_LAID,
  type FeedAgent,
  type FeedManagerThread,
  type FeedNeed,
  type FeedTaskThread,
  feedEntriesKept,
  feedEntryHandling,
  feedEntryMark,
  feedEntryTitle,
  feedFresh,
  feedLay,
  inboxFeedEntries,
  limitGroupedEntries,
  managerThreadReason,
  pinnedFeedEntries,
} from "./inbox-feed-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";
import { MANAGER_CHAT_INTENT, type ManagerChatIntent } from "./manager-chat-live.js";
import type { ManagerThreadMessage, ManagerThreadView } from "./manager-threads-live.js";
import { managerThreadView } from "./testing/manager-thread-view.js";

const ASKED: FeedNeed = FEED_NEED.ASK;

interface Card {
  readonly key: string;
  readonly activityAt: number;
  readonly unread: boolean;
  readonly due: boolean;
  readonly need?: FeedNeed;
}

function card(key: string, standing: { unread?: boolean; need?: FeedNeed; at?: number }): Card {
  const plain: Card = {
    key,
    activityAt: standing.at ?? 1,
    unread: standing.unread ?? false,
    due: false,
  };

  return standing.need === undefined ? plain : { ...plain, need: standing.need };
}

const keys = (cards: readonly Card[]) => cards.map((each) => each.key);

function layTwice(first: readonly Card[], then: readonly Card[]): ReturnType<typeof feedLay<Card>> {
  const { laid } = feedLay(first, FEED_NOTHING_LAID);

  return feedLay(then, laid);
}

test("a thread read or answered since the Inbox was laid stays where it stood, kept, until it is laid afresh", () => {
  const first = [card("ask", { need: ASKED, unread: true }), card("reply", { unread: true })];
  const read = [card("ask", {}), card("reply", {})];
  const held = layTwice(first, read);

  assert.deepEqual(keys(held.needsYou), ["ask"]);
  assert.deepEqual(keys(held.fresh), ["reply"]);

  const afresh = feedLay(read, FEED_NOTHING_LAID, undefined, (each) => each.key === "ask");

  assert.deepEqual([...keys(afresh.needsYou), ...keys(afresh.fresh)], []);
  assert.deepEqual(keys(afresh.earlier), ["reply"]);
  assert.deepEqual(keys(afresh.handled), ["ask"]);
});

test("Needs you counts only the cards that still need the reader, not an answered one it still holds", () => {
  const first = [card("ask", { need: ASKED }), card("other", { need: ASKED })];
  const answered = [card("ask", {}), card("other", { need: ASKED })];
  const held = layTwice(first, answered);

  assert.deepEqual(keys(held.needsYou), ["ask", "other"]);
  assert.equal(held.needing, 1);
});

test("a card laid in Earlier or Handled stays there through a visit, answered or replied to", () => {
  const read = [card("open", {}), card("done", {})];
  const { laid } = feedLay(read, FEED_NOTHING_LAID, undefined, (each) => each.key === "done");
  const replied = [card("open", { unread: true }), card("done", { unread: true })];
  const held = feedLay(replied, laid, undefined, () => true);

  assert.deepEqual(keys(held.earlier), ["open"]);
  assert.deepEqual(keys(held.handled), ["done"]);
  assert.deepEqual(keys(held.fresh), []);
});

test("a thread that comes to need the reader stands in Needs you at once, however it was laid", () => {
  const first = [card("thread", { unread: true }), card("quiet", {})];
  const asked = [card("thread", { need: ASKED }), card("quiet", { need: ASKED })];
  const held = layTwice(first, asked);

  assert.deepEqual(keys(held.needsYou), ["thread", "quiet"]);
  assert.deepEqual(keys(held.fresh), []);
});

test("a read card a link asks for stands in New only while it is asked for", () => {
  const read = [card("linked", {})];
  const asked = feedLay(read, FEED_NOTHING_LAID, "linked");

  assert.deepEqual(keys(asked.fresh), ["linked"]);
  assert.deepEqual(keys(feedLay(read, asked.laid).fresh), []);
});

const READER = "user-reader";

function message(id: string, at: number, own: boolean): InboxMessage {
  return own
    ? {
        id,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: READER, name: "Reader" },
        text: "Mine.",
        createdAt: at,
      }
    : { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text: "Theirs.", createdAt: at };
}

function taskThread(
  thread: readonly InboxMessage[],
  settled: Pick<InboxItem, "status" | "closedReason"> = { status: INBOX_STATUS.OPEN },
): FeedTaskThread<undefined, InboxRow> {
  const updatedAt = Math.max(...thread.map((each) => each.createdAt));

  const item: InboxItem = {
    id: "6f1c2a4e-1b9d-4c7e-9a52-3d8e0f4b7c11",
    agentId: "7a2d3b5f-2c0e-4d8f-8b63-4e9f1a5c8d22",
    key: "thread",
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title: "A thread",
    needsReply: false,
    ...settled,
    thread,
    postedAt: 1,
    updatedAt,
  };

  return {
    kind: FEED_ENTRY.TASK_THREAD,
    key: item.id,
    activityAt: updatedAt,
    unread: true,
    due: false,
    holder: undefined,
    item: inboxRowOf(item),
  };
}

test("the replies counted new on a card are those someone else sent since the feed laid it and the reader last wrote, New standing over the first", () => {
  const before = taskThread([message("1", 10, false)]);
  const { laid } = feedLay([before], FEED_NOTHING_LAID);

  const after = taskThread([
    message("1", 10, false),
    message("2", 20, false),
    message("3", 30, true),
    message("4", 40, false),
  ]);

  assert.deepEqual(feedFresh(after, laid, READER), {
    count: 1,
    more: false,
    first: { id: "4", at: 40 },
  });
  assert.equal(feedFresh(after, FEED_NOTHING_LAID, READER), undefined);

  const busy = taskThread([20, 30, 40, 50, 60, 70].map((at) => message(String(at), at, false)));

  assert.equal(feedFresh(busy, laid, READER)?.more, true);
  assert.equal(
    feedFresh(taskThread([message("1", 10, false), message("5", 50, true)]), laid, READER),
    undefined,
  );
});

test("a feed derived again keeps each card that reads the same, so only the changed card draws again", () => {
  const { item: quiet } = taskThread([message("1", 10, false)]);
  const { item: busy } = taskThread([message("2", 20, false)]);
  const other = { ...busy, id: "9b4e6c1a-3f2d-4e8b-a7c5-1d0f9e8b6a33" };

  const derive = (rows: readonly InboxRow[]) =>
    inboxFeedEntries({
      groups: [{ holder: undefined, items: rows }],
      threads: [],
      agents: [],
      readerId: READER,
      now: 100,
    });

  const first = derive([quiet, other]);
  const again = feedEntriesKept(first, derive([{ ...quiet }, { ...other }]));

  expect(again).toBe(first);

  const replied = taskThread([message("2", 20, false), message("3", 30, false)]).item;
  const next = feedEntriesKept(first, derive([{ ...quiet }, { ...replied, id: other.id }]));

  expect(next).not.toBe(first);
  expect(next[0]).toBe(first[0]);
  expect(next[1]).not.toBe(first[1]);
  expect(next[1]?.activityAt).toBe(30);
});

const ASK_MESSAGE: InboxMessage = {
  ...message("0", 5, false),
  ask: { type: INBOX_ASK.DO, steps: ["Rotate the keys."], status: INBOX_ASK_STATUS.OPEN },
};

test.each([
  {
    settled: { status: INBOX_STATUS.OPEN },
    asked: true,
    handling: { handling: FEED_HANDLING.OPEN, asked: true },
  },
  {
    settled: { status: INBOX_STATUS.OPEN },
    asked: false,
    handling: { handling: FEED_HANDLING.OPEN, asked: false },
  },
  {
    settled: { status: INBOX_STATUS.ANSWERED },
    asked: true,
    handling: { handling: FEED_HANDLING.HANDLED, settled: "Answered" },
  },
  {
    settled: { status: INBOX_STATUS.CLOSED },
    asked: true,
    handling: { handling: FEED_HANDLING.HANDLED, settled: "Resolved" },
  },
  {
    settled: { status: INBOX_STATUS.CLOSED },
    asked: false,
    handling: { handling: FEED_HANDLING.HANDLED, settled: "Done" },
  },
  {
    settled: { status: INBOX_STATUS.CLOSED, closedReason: "Fixed on main" },
    asked: false,
    handling: { handling: FEED_HANDLING.WITHDRAWN, settled: "Withdrawn" },
  },
])(
  "a card whose thread is $settled.status, asked $asked, reads as $handling",
  ({ settled, asked, handling }) => {
    const thread = asked ? [ASK_MESSAGE, message("1", 10, false)] : [message("1", 10, false)];

    assert.deepEqual(feedEntryHandling(taskThread(thread, settled), READER, 100), handling);
  },
);

test("a task card whose reminder came due stays read once the reader read it, its reminder still due", () => {
  const { item } = taskThread([message("1", 10, false)]);

  const [entry] = inboxFeedEntries({
    groups: [{ holder: undefined, items: [{ ...item, unread: false, remindAt: 50 }] }],
    threads: [],
    agents: [],
    readerId: READER,
    now: 100,
  });

  assert.deepEqual([entry?.unread, entry?.due], [false, true]);
});

test("an open ask the reader set aside stands out of Needs you until they take it back, a due reminder on the thread included", () => {
  const { item: asked } = taskThread([ASK_MESSAGE, message("1", 10, false)]);
  const item = { ...asked, waitsOn: { userId: READER, name: "Reader" } };

  const needOf = (row: InboxRow) =>
    inboxFeedEntries({
      groups: [{ holder: undefined, items: [row] }],
      threads: [],
      agents: [],
      readerId: READER,
      now: 100,
    })[0]?.need;

  assert.equal(needOf(item), FEED_NEED.ASK);
  assert.equal(needOf({ ...item, setAside: true }), undefined);
  assert.equal(needOf({ ...item, setAside: true, remindAt: 50 }), undefined, "a due reminder too");
});

function managerThread(
  asks: readonly FeedTaskThread<undefined, InboxRow>[],
): FeedManagerThread<undefined, InboxRow> {
  return {
    kind: FEED_ENTRY.MANAGER_THREAD,
    key: "manager-thread",
    activityAt: 20,
    unread: false,
    due: false,
    thread: managerThreadView(),
    asks,
    dueAsks: [],
  };
}

const MENTION = `[@Reader](https://vespin.dev/acme/person/${READER})`;

function intentThread(
  root: ManagerChatIntent | undefined,
  replies: readonly { readonly intent?: ManagerChatIntent; readonly text?: string }[],
): ManagerThreadView {
  const { thread } = managerThread([]);

  const said = (
    id: string,
    seq: number,
    intent: ManagerChatIntent | undefined,
    text: string,
  ): ManagerThreadMessage => ({
    ...thread.root,
    id,
    seq,
    clientKey: id,
    text,
    threadRoot: seq === 1 ? null : thread.rootId,
    createdAt: seq,
    ...(intent === undefined ? undefined : { intent }),
  });

  return {
    ...thread,
    root: said(thread.rootId, 1, root, thread.root.text),
    replies: replies.map((reply, at) =>
      said(`reply-${at}`, at + 2, reply.intent, reply.text ?? "Theirs."),
    ),
    replyCount: replies.length,
    latestSeq: replies.length + 1,
    lastActivityAt: replies.length + 1,
    unread: replies.length > 0,
  };
}

function laneOf(thread: ManagerThreadView): string {
  const entries = inboxFeedEntries({
    groups: [],
    threads: [thread],
    agents: [],
    readerId: READER,
    now: 100,
  });

  if (entries.length === 0) return "no card";

  const laid = feedLay(entries, FEED_NOTHING_LAID);

  if (laid.needsYou.length > 0) return "needs you";

  return laid.fresh.length > 0 ? "new" : "earlier";
}

const ASK = MANAGER_CHAT_INTENT.ASK;
const RESULT = MANAGER_CHAT_INTENT.RESULT;
const QUIET = MANAGER_CHAT_INTENT.QUIET;

test("lists a Manager's pinned threads in the order they were pinned, a quiet one included", () => {
  const thread = intentThread(undefined, [{ intent: RESULT }]);
  const quiet = intentThread(QUIET, []);
  const elsewhere = intentThread(undefined, [{ intent: ASK }]);

  const entries = pinnedFeedEntries({
    groups: [],
    threads: [
      { ...quiet, rootId: "quiet", lastActivityAt: 1 },
      { ...elsewhere, rootId: "elsewhere", agentId: "another-manager" },
      { ...thread, rootId: "result", lastActivityAt: 9 },
    ],
    readerId: READER,
    now: 100,
    managerId: "manager",
  });

  expect(entries.map((entry) => entry.thread.rootId)).toEqual(["quiet", "result"]);
});

test.each([
  { said: "an ask with no open item", root: undefined, replies: [{ intent: ASK }], lane: "new" },
  {
    said: "an answer",
    root: undefined,
    replies: [{ intent: MANAGER_CHAT_INTENT.ANSWER }],
    lane: "new",
  },
  { said: "a result", root: undefined, replies: [{ intent: RESULT }], lane: "new" },
  {
    said: "an alert",
    root: undefined,
    replies: [{ intent: MANAGER_CHAT_INTENT.ALERT }],
    lane: "new",
  },
  {
    said: "a result that mentions the reader",
    root: undefined,
    replies: [{ intent: RESULT, text: `${MENTION} it shipped.` }],
    lane: "needs you",
  },
  {
    said: "a result, then an ask with no open item",
    root: undefined,
    replies: [{ intent: RESULT }, { intent: ASK }],
    lane: "new",
  },
  { said: "a quiet note", root: undefined, replies: [{ intent: QUIET }], lane: "earlier" },
  {
    said: "a quiet note under a quiet root",
    root: QUIET,
    replies: [{ intent: QUIET }],
    lane: "no card",
  },
  { said: "no intent", root: undefined, replies: [{}], lane: "new" },
  {
    said: "a mention with no intent",
    root: undefined,
    replies: [{ text: `${MENTION} look.` }],
    lane: "needs you",
  },
  {
    said: "a quiet note, then one with no intent",
    root: undefined,
    replies: [{ intent: QUIET }, {}],
    lane: "new",
  },
])("a Manager thread whose unread replies are $said stands in $lane", ({ root, replies, lane }) => {
  expect(laneOf(intentThread(root, replies))).toBe(lane);
});

test("a busy Manager thread whose older unread replies are not held keeps today's routing, a mention lifting it", () => {
  const thread = intentThread(undefined, [{ intent: RESULT, text: `${MENTION} it shipped.` }]);

  expect(laneOf({ ...thread, replyCount: 5, readThrough: null })).toBe("needs you");
});

test("a quiet reply the reader has not seen adds nothing to the count of new replies, nor hides that older ones were cut", () => {
  const thread = intentThread(undefined, [{ intent: QUIET }, { intent: RESULT }]);
  const busy = { ...thread, replyCount: 6, readThrough: 1 };

  const [entry] = inboxFeedEntries({
    groups: [],
    threads: [busy],
    agents: [],
    readerId: READER,
    now: 100,
  });

  if (entry === undefined) throw new Error("The busy thread drew no card.");
  const laid = { ...FEED_NOTHING_LAID, activity: new Map([[entry.key, 2]]) };

  expect(feedFresh(entry, laid, READER)).toEqual({
    count: 1,
    more: false,
    first: { id: "reply-1", at: 3 },
  });
});

test("a Manager thread's unread ask stands in Needs you while open on the reader, never while it waits on someone else, and once it is answered, resolved, or its Manager withdraws or replaces it, no longer needs the reader nor reads as new", () => {
  const asking = intentThread(undefined, [{ intent: ASK }]);
  const [reply] = asking.replies;

  if (reply === undefined) throw new Error("The thread holds no ask.");
  const key = "5e6f7a8b";
  const thread = { ...asking, unread: false, replies: [{ ...reply, id: key }] };
  const { item } = taskThread([ASK_MESSAGE]);

  const reader = { userId: READER, name: "Reader" };

  const laneWith = (
    standing: Pick<InboxItem, "status" | "closedBy" | "closedReason" | "waitsOn">,
  ) => {
    const asked = {
      ...item,
      waitsOn: reader,
      ...standing,
      key,
      agentId: thread.agentId,
      unread: false,
    };

    const entries = inboxFeedEntries({
      groups: [{ holder: undefined, items: [asked] }],
      threads: [thread],
      agents: [],
      readerId: READER,
      now: 100,
    });

    const laid = feedLay(entries, FEED_NOTHING_LAID);

    if (laid.needsYou.length > 0) return "needs you";

    return laid.fresh.length > 0 ? "new" : "earlier";
  };

  expect(laneWith({ status: INBOX_STATUS.OPEN })).toBe("needs you");
  expect(
    laneWith({ status: INBOX_STATUS.OPEN, waitsOn: { userId: "someone-else", name: "Else" } }),
  ).toBe("earlier");
  expect(laneWith({ status: INBOX_STATUS.ANSWERED })).toBe("earlier");
  expect(laneWith({ status: INBOX_STATUS.CLOSED, closedBy: reader })).toBe("earlier");
  expect(
    laneWith({ status: INBOX_STATUS.CLOSED, closedReason: "Replaced by the updated ask." }),
  ).toBe("earlier");
});

test("a quiet Manager thread the reader set a reminder on or marked unread keeps its card", () => {
  const quiet = intentThread(QUIET, [{ intent: QUIET }]);

  expect(laneOf({ ...quiet, markedUnread: true })).toBe("new");
  expect(laneOf({ ...quiet, remindAt: 50 })).toBe("needs you");
});

test("a Manager thread set aside on one ask still needs the reader for another open ask", () => {
  const { item: asked } = taskThread([ASK_MESSAGE, message("1", 10, false)]);
  const other = { ...asked, id: "other", waitsOn: { userId: READER, name: "Reader" } };
  const setAside = { ...other, id: asked.id, setAside: true };
  const thread = { ...managerThread([]).thread, setAside: true };

  assert.equal(managerThreadReason(thread, [setAside, other], READER, 100)?.needsReader, true);
  assert.notEqual(managerThreadReason(thread, [setAside], READER, 100)?.needsReader, true);
});

test("a Manager's card whose asks were answered and resolved reads as answered, whichever came first", () => {
  const resolved = taskThread([message("1", 10, false)], { status: INBOX_STATUS.CLOSED });
  const answered = taskThread([message("2", 20, false)], { status: INBOX_STATUS.ANSWERED });

  const manager = managerThread([resolved, answered]);

  assert.deepEqual(feedEntryHandling(manager, READER, 100), {
    handling: FEED_HANDLING.HANDLED,
    settled: "Answered",
  });
  expect(feedEntryMark(manager, READER, 100)).toMatchObject({
    label: "Answered",
    reason: undefined,
  });
  expect(managerThreadReason(manager.thread, [resolved.item, answered.item], READER, 100)).toBe(
    undefined,
  );
});

test("a Manager thread's due reminder stays once the reader opens the thread, which reads as read", () => {
  const thread = intentThread(undefined, [{ intent: RESULT }]);

  const entryAt = (now: number) =>
    inboxFeedEntries({
      groups: [],
      threads: [{ ...thread, unread: false, readThrough: 60, remindAt: 50 }],
      agents: [],
      readerId: READER,
      now,
    })[0];

  expect(entryAt(49)).toMatchObject({ unread: false, due: false, remindAt: 50 });
  expect(entryAt(49)?.need).toBe(undefined);
  expect(entryAt(100)).toMatchObject({ unread: false, due: true, need: FEED_NEED.REMINDER });
});

test("a held mention the service has not counted reads as unread only after the reader's own last reply", () => {
  const thread = intentThread(undefined, [{ text: `${MENTION} look.` }, {}]);
  const [mention, reply] = thread.replies;

  if (mention === undefined || reply === undefined) throw new Error("The thread holds no reply.");
  const own = { ...reply, authorUserId: READER };

  expect(laneOf(thread)).toBe("needs you");
  expect(laneOf({ ...thread, replies: [mention, own] })).toBe("earlier");
  expect(laneOf({ ...thread, replies: [own, { ...mention, createdAt: 9 }] })).toBe("needs you");
});

test("a Manager's card is titled by its latest open ask, else its latest ask, else its first message's first line", () => {
  const askWith = (title: string, status: (typeof INBOX_STATUS)[keyof typeof INBOX_STATUS]) => {
    const asked = taskThread([message("1", 10, false)], { status });

    return { ...asked, item: { ...asked.item, title } };
  };

  const earlierAnswered = askWith("Earlier answered ask", INBOX_STATUS.ANSWERED);
  const newerOpen = askWith("Newer open ask", INBOX_STATUS.OPEN);
  const earlierOpen = askWith("Earlier open ask", INBOX_STATUS.OPEN);
  const newerAnswered = askWith("Newer answered ask", INBOX_STATUS.ANSWERED);

  expect([
    feedEntryTitle(managerThread([earlierAnswered, newerOpen])),
    feedEntryTitle(managerThread([earlierOpen, newerOpen])),
    feedEntryTitle(managerThread([earlierOpen, newerAnswered])),
    feedEntryTitle(managerThread([earlierAnswered, newerAnswered])),
    feedEntryTitle(managerThread([])),
  ]).toEqual([
    "Newer open ask",
    "Newer open ask",
    "Earlier open ask",
    "Newer answered ask",
    "Two asks.",
  ]);
});

test.each([
  [
    "names a mention its stored title opens with",
    "[@Grace Hopper](https://vespin.dev/acme/person/user-grace) approve the screenshots?",
    "Grace Hopper approve the screenshots?",
  ],
  ["keeps the number its stored title opens with", "1. Overview", "1. Overview"],
  [
    "drops the emphasis its stored title wraps around a link",
    "*Review [**the guide**](https://example.com)*",
    "Review the guide",
  ],
  ["draws no title where its stored title says nothing", " ", undefined],
])("a card %s", (_, title, shown) => {
  const asked = taskThread([message("1", 10, false)]);
  const titled = { ...asked, item: { ...asked.item, title } };

  assert.deepEqual(
    [feedEntryTitle(titled), feedEntryTitle(managerThread([titled]))],
    [shown, shown],
  );
});

test("a card's ring marks a no-ask task thread done, resolves an ask, and offers nothing on a Manager thread with no ask or once settled", () => {
  const unasked = taskThread([message("1", 10, false)]);
  const asked = taskThread([ASK_MESSAGE, message("1", 10, false)]);
  const settled = taskThread([message("1", 10, false)], { status: INBOX_STATUS.CLOSED });

  const press = (entry: Parameters<typeof feedEntryMark>[0]) => {
    const mark = feedEntryMark(entry, READER, 100);

    return [mark?.label, mark?.settle?.items.length, mark?.settle?.words];
  };

  assert.deepEqual(
    [press(managerThread([])), press(unasked), press(asked), press(settled)],
    [
      [undefined, undefined, undefined],
      ["Mark done", 1, "Marked done"],
      ["Resolve", 1, undefined],
      ["Done", undefined, undefined],
    ],
  );
});

test("lists as failed for the reader the agent a teammate's Manager started on their ask, and the starter's own where the service names no one", () => {
  const failed = (id: string, rest: Partial<FeedAgent>): FeedAgent => ({
    id,
    taskId: null,
    title: id,
    status: AGENT_STATUS.FAILED,
    startedBy: { userId: "user-teammate", name: "Teammate" },
    settledAt: 10,
    ...rest,
  });

  const agents = [
    failed("asked", { worksFor: [READER] }),
    failed("teammate's", { worksFor: ["user-teammate"] }),
    failed("own", { startedBy: { userId: READER, name: "Reader" } }),
  ];

  const entries = inboxFeedEntries({ groups: [], threads: [], agents, readerId: READER, now: 100 });

  assert.deepEqual(
    entries
      .flatMap((entry) => (entry.kind === FEED_ENTRY.AGENT_FAILED ? [entry.agent.id] : []))
      .toSorted(),
    ["asked", "own"],
  );
});

test("agents a provider's usage limit stopped read as one card naming every one, newest first, apart from other failures", () => {
  const failed = (id: string, model: string, settledAt: number, limited: boolean) => ({
    id,
    taskId: null,
    title: id,
    status: AGENT_STATUS.FAILED,
    startedBy: { userId: READER, name: "Reader" },
    settledAt,
    model,
    turn: {
      id,
      queuedAt: 0,
      status: TURN_STATUS.FAILED,
      failure: limited ? AGENT_FAILURE.PLAN_LIMIT : AGENT_FAILURE.MODEL,
    },
  });

  const entries = limitGroupedEntries(
    inboxFeedEntries({
      groups: [],
      threads: [],
      agents: [
        failed("first", "anthropic/claude-opus-5-5", 10, true),
        failed("crashed", "anthropic/claude-opus-5-5", 20, false),
        failed("newest", "anthropic/claude-sonnet-5-5", 30, true),
        failed("codex", "openai/gpt-5.5", 40, true),
      ],
      readerId: READER,
      now: 100,
    }),
  );

  const shown = entries.map((entry) =>
    entry.kind === FEED_ENTRY.AGENT_FAILED
      ? [
          entry.limitReached?.limit,
          entry.limitReached?.agents.map((agent) => agent.id) ?? entry.agent.id,
        ]
      : [],
  );

  assert.deepEqual(shown, [
    [undefined, "crashed"],
    ["Claude", ["newest", "first"]],
    ["Codex", ["codex"]],
  ]);
});

test("a Manager's feed holds only the cards that Manager posted", () => {
  const theirs = managerThread([]);
  const other = taskThread([ASK_MESSAGE]);

  expect(agentFeedEntries([other, theirs], "manager")).toEqual([theirs]);
  expect(agentFeedEntries([other, theirs], other.item.agentId)).toEqual([other]);
});
