import assert from "node:assert/strict";
import { test } from "vitest";
import { inboxRowOf } from "./inbox-digest.js";
import { feedNeedsYouCount, inboxFeedEntries } from "./inbox-feed-model.js";
import type { InboxAgentHolder } from "./inbox-list-model.js";
import { inboxWidgetAfterSettle, inboxWidgetSnapshot } from "./inbox-widget-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "./manager-chat-live.js";
import type { ManagerThreadView } from "./manager-threads-live.js";
import { MENTION_KIND, mentionMarkdown } from "./mention-link.js";

const READER = { userId: "user-reader", name: "Reader" };

const NOW = 1_000;

const MANAGER_ROOT = "a1b2c3d4";

const holder: InboxAgentHolder = {
  agent: {
    id: "agent-coder",
    name: "Coder",
    model: "anthropic/claude-opus-5.5",
    workspaceId: "workspace",
    repository: null,
  },
};

const manager: InboxAgentHolder = {
  agent: { ...holder.agent, id: "agent-manager", name: "Release manager" },
};

function asked(id: string, at: number): InboxMessage {
  return {
    id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: "Which account?",
    createdAt: at,
    ask: {
      type: INBOX_ASK.DECIDE,
      options: [{ label: "Operating" }, { label: "Payroll" }],
      status: INBOX_ASK_STATUS.OPEN,
    },
  };
}

function said(id: string, at: number, text: string): InboxMessage {
  return { id, author: INBOX_MESSAGE_AUTHOR.AGENT, text, createdAt: at };
}

function item(id: string, thread: readonly InboxMessage[], more: Partial<InboxItem> = {}) {
  const updatedAt = Math.max(...thread.map((each) => each.createdAt));

  const whole: InboxItem = {
    id,
    agentId: holder.agent.id,
    key: id,
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title: `Thread ${id}`,
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    waitsOn: READER,
    thread,
    postedAt: thread[0]?.createdAt ?? 0,
    updatedAt,
    ...more,
  };

  return inboxRowOf(whole);
}

function managerMessage(id: string, at: number): ManagerChatLiveMessage & { agentId: string } {
  return {
    id,
    agentId: manager.agent.id,
    seq: at,
    clientKey: id,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: manager.agent.name,
    text: "Two asks.",
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: at,
    editedAt: null,
  };
}

const managerThread: ManagerThreadView = {
  agentId: manager.agent.id,
  rootId: MANAGER_ROOT,
  rootSeq: 1,
  latestSeq: 1,
  replyCount: 0,
  managerTitle: manager.agent.name,
  managerFace: null,
  lastActivityAt: 60,
  unread: false,
  readThrough: null,
  markedUnread: false,
  remindAt: null,
  remindThrough: null,
  root: managerMessage(MANAGER_ROOT, 1),
  replies: [],
  askedEarlier: [],
};

test("the widget counts what the Inbox calls needs you: an ask, a mention, and a Manager's thread once, never a post or a put-off ask, and one of the thread's two asks settling leaves it counted", () => {
  const mention = mentionMarkdown(
    { kind: MENTION_KIND.PERSON, userId: READER.userId },
    READER.name,
    { workspace: "stage", repository: null },
  );

  const mentioned: InboxMessage = {
    id: "mention-message",
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    member: { userId: "user-teammate", name: "Teammate" },
    text: `${mention} can you look?`,
    createdAt: 40,
  };

  const onManager = { agentId: manager.agent.id };

  const groups = [
    {
      holder,
      items: [
        item("ask", [asked("ask-message", 10)]),
        item("post", [said("post-message", 20, "Done.")], { unread: true }),
        item("later", [asked("later-message", 30)], { remindAt: NOW + 1 }),
        item("mention", [said("before", 35, "Hi."), mentioned], { unread: true }),
      ],
    },
    {
      holder: manager,
      items: [
        item("manager-first", [asked("m1", 50)], { ...onManager, key: MANAGER_ROOT }),
        item("manager-second", [asked("m2", 60)], { ...onManager, key: MANAGER_ROOT }),
      ],
    },
  ];

  const entries = inboxFeedEntries({
    groups,
    threads: [managerThread],
    agents: [],
    readerId: READER.userId,
    now: NOW,
  });

  const snapshot = inboxWidgetSnapshot({ workspace: "Stage", workspaces: 2, entries });

  assert.equal(snapshot.waiting, 3);
  assert.equal(snapshot.waiting, feedNeedsYouCount(entries));
  assert.deepEqual(
    snapshot.rows.map((row) => row.id),
    ["manager-second", "mention", "ask"],
  );
  assert.ok(!snapshot.ids.includes("post") && !snapshot.ids.includes("later"));
  assert.equal(inboxWidgetAfterSettle(snapshot, "manager-first").waiting, 3);
  assert.equal(inboxWidgetAfterSettle(snapshot, "ask").waiting, 2);
});
