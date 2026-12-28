import { MESSAGE_PART, type Message, THREAD_AUTHOR, THREAD_KIND } from "@repo/wire/thread";
import { describe, expect, it } from "vitest";
import { FEED_NEED } from "../inbox-feed-model.js";
import { MANAGER_CHAT_INTENT, type ManagerChatIntent } from "../manager-chat-live.js";
import {
  feed,
  focus,
  INBOX_FILTER,
  INBOX_THREAD_ASK,
  type InboxThread,
  type InboxThreadRow,
  inboxFiltered,
  inboxModel,
  mail,
} from "./index.js";

const NOW = 100;

const ADA = { userId: "ada", name: "Ada" };
const GRACE = { userId: "grace", name: "Grace" };
const BY_ADA = { kind: THREAD_AUTHOR.MEMBER, member: ADA } as const;
const BY_GRACE = { kind: THREAD_AUTHOR.MEMBER, member: GRACE } as const;
const BY_AGENT = { kind: THREAD_AUTHOR.AGENT, agentId: "manager" } as const;

const MENTION = "[@Ada](https://vespin.dev/acme/person/ada) look";

function said(at: number, author: Message["author"] = BY_AGENT, text = "Ok"): Message {
  return {
    id: `at-${at}`,
    threadId: "thread",
    seq: at,
    role: author.kind === THREAD_AUTHOR.AGENT ? "assistant" : "user",
    author,
    parts: [{ type: MESSAGE_PART.TEXT, text }],
    createdAt: at,
  };
}

function inboxRow(
  id: string,
  messages: readonly Message[],
  { readThrough, markedUnread, ...rest }: RowRest = {},
): InboxThreadRow {
  return {
    thread: {
      id,
      subject: { kind: THREAD_KIND.INBOX, itemId: id },
      createdAt: 1,
      ...(readThrough === undefined ? undefined : { readThrough }),
      ...(markedUnread === undefined ? undefined : { markedUnread }),
    },
    messages,
    workspaceId: "acme",
    agentId: "coder",
    ...rest,
  };
}

type RowRest = Partial<Omit<InboxThreadRow, "thread" | "messages">> & {
  readonly readThrough?: number;
  readonly markedUnread?: boolean;
};

function chatRow(id: string, messages: readonly Message[], rest: RowRest = {}): InboxThreadRow {
  const row = inboxRow(id, messages, { agentId: "manager", ...rest });

  return {
    ...row,
    thread: {
      ...row.thread,
      subject: { kind: THREAD_KIND.MANAGER_CHAT, agentId: "manager" },
      parentMessageId: "at-1",
    },
  };
}

function openAsk(waitsOn: typeof ADA | undefined, at = 1): Pick<InboxThreadRow, "ask"> {
  return { ask: { state: INBOX_THREAD_ASK.OPEN, messageId: `at-${at}`, waitsOn } };
}

function withdrawnAsk(at: number, settledAt: number): Pick<InboxThreadRow, "ask"> {
  return { ask: { state: INBOX_THREAD_ASK.WITHDRAWN, messageId: `at-${at}`, settledAt } };
}

function intents(...each: readonly [number, ManagerChatIntent][]): Pick<InboxThreadRow, "intents"> {
  return { intents: new Map(each.map(([at, intent]) => [`at-${at}`, intent])) };
}

function modelOf(rows: readonly InboxThreadRow[], viewerId: string | undefined = "ada") {
  return inboxModel({ rows, viewerId, now: NOW });
}

function idsOf(threads: readonly InboxThread<InboxThreadRow>[]): readonly string[] {
  return threads.map(({ row }) => row.thread.id);
}

const { ASK, QUIET, RESULT } = MANAGER_CHAT_INTENT;

describe("unread", () => {
  it.each<{ where: string; row: InboxThreadRow; unread: boolean }>([
    { where: "never read", row: inboxRow("a", [said(1)]), unread: true },
    { where: "read to its end", row: inboxRow("a", [said(1)], { readThrough: 1 }), unread: false },
    {
      where: "read, then marked unread",
      row: inboxRow("a", [said(1)], { readThrough: 1, markedUnread: true }),
      unread: true,
    },
    {
      where: "answered by the viewer, whose read mark stayed behind",
      row: chatRow("a", [said(1), said(2), said(3, BY_ADA)], { readThrough: 1 }),
      unread: false,
    },
    {
      where: "written in by someone else after the viewer",
      row: chatRow("a", [said(1), said(2, BY_ADA), said(3)], { readThrough: 1 }),
      unread: true,
    },
    {
      where: "whose ask its agent withdrew",
      row: inboxRow("a", [said(1), said(2)], withdrawnAsk(1, 2)),
      unread: false,
    },
    {
      where: "written in after its agent withdrew the ask",
      row: inboxRow("a", [said(1), said(3)], withdrawnAsk(1, 2)),
      unread: true,
    },
    {
      where: "in a Manager chat, holding only a withdrawn ask",
      row: chatRow("a", [said(1), said(2)], { readThrough: 1, ...withdrawnAsk(2, 4) }),
      unread: false,
    },
    {
      where: "in a Manager chat, holding a result beside a withdrawn ask",
      row: chatRow("a", [said(1), said(2), said(3)], { readThrough: 1, ...withdrawnAsk(3, 4) }),
      unread: true,
    },
    {
      where: "holding only quiet replies",
      row: chatRow("a", [said(1), said(2)], intents([2, QUIET])),
      unread: false,
    },
    {
      where: "holding a quiet reply and a plain one",
      row: chatRow("a", [said(1), said(2), said(3)], intents([2, QUIET])),
      unread: true,
    },
    {
      where: "read, with a reminder come due",
      row: inboxRow("a", [said(1)], { readThrough: 1, remindAt: 50 }),
      unread: false,
    },
  ])("is $unread for a thread $where", ({ row, unread }) => {
    expect(modelOf([row]).threads[0]?.unread).toBe(unread);
  });
});

describe("waiting on the viewer", () => {
  const read = { readThrough: 90 };

  it.each<{
    where: string;
    row: InboxThreadRow;
    viewerId?: string;
    need: InboxThread<InboxThreadRow>["need"];
  }>([
    {
      where: "an ask that waits on them",
      row: inboxRow("a", [said(1)], { ...read, ...openAsk(ADA) }),
      need: FEED_NEED.ASK,
    },
    {
      where: "an ask that waits on someone else",
      row: inboxRow("a", [said(1)], openAsk(GRACE)),
      need: undefined,
    },
    {
      where: "an ask that names no one",
      row: inboxRow("a", [said(1)], openAsk(undefined)),
      need: undefined,
    },
    {
      where: "an ask a member wrote under, now the agent's turn",
      row: inboxRow("a", [said(1), said(2, BY_GRACE)], openAsk(ADA)),
      need: undefined,
    },
    {
      where: "an answered ask",
      row: inboxRow("a", [said(1)], {
        ask: { state: INBOX_THREAD_ASK.ANSWERED, messageId: "at-1", settledAt: 2 },
      }),
      need: undefined,
    },
    {
      where: "an ask they set aside",
      row: inboxRow("a", [said(1)], { ...openAsk(ADA), setAside: true, remindAt: 50 }),
      need: undefined,
    },
    {
      where: "an ask with a reminder still ahead",
      row: inboxRow("a", [said(1)], { ...openAsk(ADA), remindAt: 101 }),
      need: undefined,
    },
    {
      where: "an unread post sent as an ask with no open ask on the thread",
      row: chatRow("a", [said(1), said(2)], intents([2, ASK])),
      need: undefined,
    },
    {
      where: "a post sent as an ask whose thread says it waits on someone else",
      row: chatRow("a", [said(1), said(2)], { ...intents([2, ASK]), ...openAsk(GRACE, 2) }),
      need: undefined,
    },
    {
      where: "an unread mention",
      row: chatRow("a", [said(1), said(2, BY_AGENT, MENTION)]),
      need: FEED_NEED.MENTION,
    },
    {
      where: "a mention they read",
      row: chatRow("a", [said(1), said(2, BY_AGENT, MENTION)], read),
      need: undefined,
    },
    {
      where: "a mention in a post sent as a result",
      row: chatRow("a", [said(1), said(2, BY_AGENT, MENTION)], intents([2, RESULT])),
      need: FEED_NEED.MENTION,
    },
    {
      where: "a mention they replied after",
      row: chatRow("a", [said(1), said(2, BY_AGENT, MENTION), said(3, BY_ADA), said(4)]),
      need: undefined,
    },
    {
      where: "a member's mention in an Inbox thread",
      row: inboxRow("a", [said(1), said(2, BY_GRACE, MENTION)]),
      need: FEED_NEED.MENTION,
    },
    {
      where: "an agent's mention in an Inbox thread",
      row: inboxRow("a", [said(1, BY_AGENT, MENTION)]),
      need: undefined,
    },
    {
      where: "a reminder come due",
      row: inboxRow("a", [said(1)], { ...read, remindAt: NOW }),
      need: FEED_NEED.REMINDER,
    },
  ])("reads $need for $where", ({ row, need }) => {
    expect(modelOf([row]).threads[0]?.need).toBe(need);
  });

  it("is nothing while no one is signed in", () => {
    const row = inboxRow("a", [said(1)], openAsk(undefined));

    expect(inboxModel({ rows: [row], viewerId: undefined, now: NOW }).badge).toBe(0);
  });
});

const ROWS: readonly InboxThreadRow[] = [
  inboxRow("read", [said(10)], { readThrough: 10 }),
  inboxRow("asked", [said(20)], { readThrough: 20, ...openAsk(ADA, 20) }),
  inboxRow("grace's", [said(30)], { readThrough: 30, ...openAsk(GRACE, 30) }),
  chatRow("result", [said(1), said(40)], { readThrough: 1, workspaceId: "globex" }),
  chatRow("mentioned", [said(1), said(50, BY_GRACE, MENTION)], { readThrough: 1 }),
  inboxRow("later", [said(60)], { ...openAsk(ADA, 60), remindAt: 200 }),
  inboxRow("due", [said(5)], { readThrough: 5, remindAt: 70 }),
  inboxRow("answered", [said(80)], {
    readThrough: 80,
    ask: { state: INBOX_THREAD_ASK.ANSWERED, messageId: "at-80", settledAt: 80 },
  }),
  chatRow("done", [said(1), said(15)], { readThrough: 15, pinned: true }),
  inboxRow("pinned", [said(25)], { pinned: true }),
];

const NEWEST_FIRST = [
  "answered",
  "due",
  "later",
  "mentioned",
  "result",
  "grace's",
  "pinned",
  "asked",
  "done",
  "read",
];

describe("the filters", () => {
  it.each<{ filter: Parameters<typeof inboxFiltered>[1]; ids: readonly string[] }>([
    { filter: { kind: INBOX_FILTER.ALL }, ids: NEWEST_FIRST },
    { filter: { kind: INBOX_FILTER.WAITING }, ids: ["due", "mentioned", "asked"] },
    { filter: { kind: INBOX_FILTER.UNREAD }, ids: ["later", "mentioned", "result", "pinned"] },
    { filter: { kind: INBOX_FILTER.WORKSPACE, workspaceId: "globex" }, ids: ["result"] },
    {
      filter: { kind: INBOX_FILTER.MANAGER, agentId: "manager" },
      ids: ["mentioned", "result", "done"],
    },
  ])("$filter.kind keeps $ids, newest first", ({ filter, ids }) => {
    const filtered = inboxFiltered(modelOf(ROWS), filter);

    expect(idsOf(filtered.threads)).toEqual(ids);
    expect(filtered.badge).toBe(
      inboxFiltered(filtered, { kind: INBOX_FILTER.WAITING }).threads.length,
    );
  });

  it("counts on the badge what waits on the viewer", () => {
    expect(modelOf(ROWS).badge).toBe(3);
  });
});

describe("the views", () => {
  const model = modelOf(ROWS);

  it("feed groups by what needs the viewer, what is new, and what is handled", () => {
    const { needsYou, fresh, earlier, handled } = feed(model);

    expect({
      needsYou: idsOf(needsYou),
      fresh: idsOf(fresh),
      earlier: idsOf(earlier),
      handled: idsOf(handled),
    }).toEqual({
      needsYou: ["due", "mentioned", "asked"],
      fresh: ["later", "result", "pinned"],
      earlier: ["grace's", "done", "read"],
      handled: ["answered"],
    });
  });

  it("mail keeps pinned threads over what is left to act on", () => {
    const { pinned, rest } = mail(model);

    expect({ pinned: idsOf(pinned), rest: idsOf(rest) }).toEqual({
      pinned: ["pinned", "done"],
      rest: ["due", "mentioned", "result", "grace's", "asked"],
    });
  });

  it("focus holds what is left to act on", () => {
    expect(idsOf(focus(model))).toEqual([
      "due",
      "mentioned",
      "result",
      "grace's",
      "pinned",
      "asked",
    ]);
  });

  it("agree on which threads are unread, a put off one standing in the feed alone", () => {
    const { needsYou, fresh, earlier, handled } = feed(model);
    const { pinned, rest } = mail(model);

    const unreadIn = (threads: readonly InboxThread<InboxThreadRow>[]) =>
      idsOf(threads.filter(({ unread }) => unread)).toSorted();

    const unread = ["mentioned", "pinned", "result"];

    expect(unreadIn([...needsYou, ...fresh, ...earlier, ...handled])).toEqual(["later", ...unread]);
    expect(unreadIn([...pinned, ...rest])).toEqual(unread);
    expect(unreadIn(focus(model))).toEqual(unread);
  });
});
