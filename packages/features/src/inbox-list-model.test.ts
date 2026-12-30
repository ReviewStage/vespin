import assert from "node:assert/strict";
import { expect, test } from "vitest";
import { inboxRowOf } from "./inbox-digest.js";
import {
  ANSWER_TONE,
  agentHolder,
  agentThreadsLine,
  holderDisplayName,
  holderName,
  INBOX_EVENT_WORDS,
  INBOX_SHOW,
  inboxList,
  inboxPreviewMarkdown,
  inboxThreadEventsShown,
  inboxWaitingAt,
  nodOnOpen,
  openItems,
  readersItem,
  sentStamp,
} from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
} from "./inbox-wire.js";

const READER = "user-dana";

function notice(revision: number): InboxItem {
  return {
    id: "8a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a2b",
    agentId: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    key: "deploy-note",
    revision,
    version: 1,
    title: "The preview is up",
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    startedBy: { userId: READER, name: "Dana" },
    thread: [],
    postedAt: 1,
    updatedAt: 1,
  };
}

test("a Manager's inbox row shows its personal name, or its title where it has none", () => {
  const holder = (personalName?: string | null) =>
    agentHolder({
      id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
      name: "Performance",
      personalName,
      model: "anthropic/claude-opus-5.5",
      workspaceId: "workspace-1",
      repository: null,
    });

  expect(holderDisplayName(holder("Alex"))).toBe("Alex");
  expect(holderName(holder("Alex"))).toBe("Performance");
  expect(holderDisplayName(holder(null))).toBe("Performance");
  expect(holderDisplayName(holder())).toBe("Performance");
});

const EMPTY = { note: "", attachments: [] };

test("opening a notice acknowledges it once a revision, and never over words in its box", () => {
  const first = nodOnOpen(undefined, inboxRowOf(notice(3)), READER, EMPTY);
  assert.equal(first.nods, true);

  const again = nodOnOpen(first.opened, inboxRowOf(notice(3)), READER, EMPTY);
  assert.equal(again.nods, false);

  const drafted = nodOnOpen(again.opened, inboxRowOf(notice(4)), READER, {
    note: "Looks good, but",
    attachments: [],
  });

  assert.equal(drafted.nods, false);
  assert.equal(nodOnOpen(drafted.opened, inboxRowOf(notice(4)), READER, EMPTY).nods, false);
});

test("an ask replaced from another item names that ask, at the moment it was replaced, after the replies before it", () => {
  const replacedBy = {
    id: "5d6e7f80-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
    key: "c41d7a30",
    title: "Which queue, and which region?",
  };

  const item: InboxItem = {
    ...notice(2),
    status: INBOX_STATUS.CLOSED,
    settledAt: 5,
    closedReason: "Asked again later in this thread.",
    replacedBy,
    thread: [
      {
        id: "0b0e0f0a-0000-4000-8000-000000000001",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Which queue sends the invitation emails?",
        createdAt: 1,
        ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.REPLACED },
      },
      {
        id: "0b0e0f0a-0000-4000-8000-000000000002",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: READER, name: "Dana" },
        text: "Still checking with the team.",
        createdAt: 3,
      },
    ],
  };

  const names = { agentName: "Competition", readerId: READER, memberName: () => undefined };

  expect([...inboxThreadEventsShown(item, names)]).toEqual([
    [
      1,
      [
        {
          key: "0b0e0f0a-0000-4000-8000-000000000001",
          who: { name: "Competition", agent: true },
          did: INBOX_EVENT_WORDS.REPLACED_BY_QUESTION,
          at: 5,
          replacement: replacedBy,
        },
      ],
    ],
  ]);
});

test("a preview keeps the last message's links and files for the chat's renderer to draw as chips", () => {
  const linked = "Opened [Fix ledger rounding](https://vespin.dev/stage/task/4521) for review.";

  const plan = {
    attachmentId: "3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a6b",
    name: "plan.pdf",
    mediaType: "application/pdf",
  };

  const opened = {
    id: "0b0e0f0a-0000-4000-8000-000000000003",
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: linked,
    createdAt: 1,
  };

  const replied = (text: string): InboxItem => ({
    ...notice(1),
    thread: [
      opened,
      {
        id: "0b0e0f0a-0000-4000-8000-000000000004",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: READER, name: "Dana" },
        text,
        files: [plan],
        createdAt: 2,
      },
    ],
  });

  const preview = (item: InboxItem) => inboxPreviewMarkdown(inboxRowOf(item), () => "Dana");

  expect(preview({ ...notice(1), thread: [opened] })).toEqual({
    messageId: opened.id,
    words: linked,
    files: [],
  });
  expect(preview(replied(""))).toEqual({
    messageId: "0b0e0f0a-0000-4000-8000-000000000004",
    words: "Dana: [File: plan.pdf]",
    files: [plan],
  });
  expect(preview(replied("Here's the plan")).words).toBe("Dana: [File: plan.pdf] Here's the plan");
  expect(preview(replied("See [File: plan.pdf] first")).words).toBe(
    "Dana: See [File: plan.pdf] first",
  );
});

test("a preview of an open ask names the ask's message, not a later one", () => {
  const linked = "Read [Fix ledger rounding](https://vespin.dev/stage/task/4521)";

  const asked = {
    id: "0b0e0f0a-0000-4000-8000-000000000006",
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: "One thing to read first.",
    createdAt: 1,
    ask: { type: INBOX_ASK.DO, status: INBOX_ASK_STATUS.OPEN, steps: [linked] },
  };

  const later = {
    id: "0b0e0f0a-0000-4000-8000-000000000007",
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: "The build is green.",
    createdAt: 2,
  };

  const item: InboxItem = {
    ...notice(1),
    needsReply: true,
    waitsOn: { userId: READER, name: "Dana" },
    thread: [asked, later],
  };

  const preview = inboxPreviewMarkdown(inboxRowOf(item), () => "Dana");

  expect(preview.words).toContain(linked);
  expect(preview.messageId).toBe(asked.id);
});

test("a member's reply an outside app sent names that app after them in the preview, and the CLI reads as CLI", () => {
  const replied = (via: InboxMessage["via"]): InboxItem => ({
    ...notice(1),
    thread: [
      {
        id: "0b0e0f0a-0000-4000-8000-000000000005",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: READER, name: "Dana" },
        text: "Ship it",
        createdAt: 2,
        ...(via === undefined ? undefined : { via }),
      },
    ],
  });

  const preview = (item: InboxItem) => inboxPreviewMarkdown(inboxRowOf(item), () => "Dana").words;

  expect(preview(replied(undefined))).toBe("Dana: Ship it");
  expect(preview(replied({ clientId: "client-claude-code", name: "Claude Code" }))).toBe(
    "Dana via Claude Code: Ship it",
  );
  expect(preview(replied({ clientId: "vespin-cli", name: "Vespin CLI" }))).toBe(
    "Dana via CLI: Ship it",
  );
  expect(preview(replied({ clientId: "client-unnamed" }))).toBe("Dana via an app: Ship it");
});

test("an agent's Inbox chip counts its waiting threads from the attention rows before its own threads are read", () => {
  const asking = (id: string, at: number): InboxItem => ({
    ...notice(1),
    id,
    needsReply: true,
    waitsOn: { userId: READER, name: "Dana" },
    postedAt: at,
    updatedAt: at,
    thread: [
      {
        id: `${id.slice(0, -1)}9`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Ship without the audit log line?",
        createdAt: at,
        ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
      },
    ],
  });

  const waiting = [
    inboxRowOf(asking("9a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a21", 2)),
    inboxRowOf(asking("9a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a22", 1)),
  ];

  const settled = inboxRowOf(notice(1));
  const agentId = settled.agentId;

  expect(agentThreadsLine({ attending: waiting, posted: undefined }, agentId, READER, 3)).toEqual({
    words: "Inbox",
    waiting: 2,
  });

  expect(
    agentThreadsLine({ attending: [settled], posted: undefined }, agentId, READER, 3),
  ).toBeUndefined();

  expect(agentThreadsLine({ attending: [], posted: [settled] }, agentId, READER, 3)?.waiting).toBe(
    0,
  );
});

test("either pick of a two-option decide stamps the same tone", () => {
  const options = [{ label: "Monday" }, { label: "Friday" }];
  const ask = { type: INBOX_ASK.DECIDE, options, status: INBOX_ASK_STATUS.ANSWERED } as const;

  const tones = options.map(
    ({ label }) => sentStamp({ ask: "ask", reply: INBOX_REPLY.CHOSE, choices: [label] }, ask).tone,
  );

  assert.deepEqual(tones, [ANSWER_TONE.AHEAD, ANSWER_TONE.AHEAD]);
});

test("a thread that names nobody waits on no reader, in the count and in Needs me, and stays open to anyone's answer", () => {
  const { startedBy: _, ...unaddressed } = notice(1);

  const asking = inboxRowOf({
    ...unaddressed,
    needsReply: true,
    thread: [
      {
        id: "9a2f6c1e-3b4d-4e5f-9a6b-7c8d9e0f1a29",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Ship without the audit log line?",
        createdAt: 1,
        ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
      },
    ],
  });

  const groups = [
    {
      holder: {
        agent: {
          id: asking.agentId,
          name: "Deployer",
          workspaceId: "ws-1",
          model: "model-1",
          repository: null,
        },
      },
      items: [asking],
    },
  ];

  expect(inboxWaitingAt(groups, READER, 3).waiting.get(undefined)?.total ?? 0).toBe(0);
  expect(
    inboxList(groups, { show: INBOX_SHOW.NEEDS_ME, chosen: undefined, readerId: READER }).items,
  ).toEqual([]);
  expect(openItems(groups).map(({ item }) => item.id)).toEqual([asking.id]);
  expect(readersItem(asking, READER)).toBe(true);
});
