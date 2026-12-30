// @vitest-environment jsdom

import assert from "node:assert/strict";
import { CALL_FAULT } from "@repo/features";
import {
  AGENT_CALL_FAILURE,
  type AgentInboxMessagedView,
  type AgentInboxMessageParams,
  INBOX_SCOPE_KIND,
} from "@repo/features/agent-view";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { inboxAskingThread, inboxRowOf } from "@repo/features/inbox-digest";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import { filesLost, UNHEARD_UNDELIVERED } from "@repo/features/inbox-undelivered";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { INBOX_SENDING, inboxSendingDrawn } from "@repo/features/inbox-writes";
import { LIVE_READ } from "@repo/features/live-wire";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND, UNSEQUENCED } from "@repo/host/pool-rows";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { DRAFT_PLACE, useDraft, useDraftsOwner } from "../composer-drafts.js";
import { installShownFailureReporter } from "../failure-report.js";
import { LiveReadSubscription } from "../live-reads.js";
import { fakeActPort, fakeAppBridge, heldUntilClosed } from "../testing/app-bridge.js";
import { handHostReads, signedInAs } from "../testing/app-state.js";
import {
  settle,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { type DrawnMessageRow, messageRow } from "../testing/manager-threads.js";
import { agentsControl } from "../testing/tasks-control.js";
import { HeldReplies } from "./held-reply.js";
import { undeliveredReplies } from "./inbox-undelivered.js";
import {
  pendingRepliesOn,
  type TaskInboxControl,
  undeliveredRepliesOn,
  useTaskInbox,
} from "./use-task-inbox.js";

const TASK = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const AGENT = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";
const READER = { userId: "user-reader", name: "Dana Reyes" };
const WORDS = "Raise it to 90%";

const ITEM: InboxItem = {
  id: "a1b2c3d4-0000-4000-8000-000000000001",
  agentId: AGENT,
  key: "0001",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "Alerts wired",
  needsReply: false,
  status: INBOX_STATUS.OPEN,
  thread: [
    {
      id: "f1b2c3d4-0000-4000-8000-000000000001",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: "The alert fires at 80%.",
      createdAt: 1_000,
    },
  ],
  postedAt: 1_000,
  updatedAt: 1_000,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  undeliveredReplies.set(() => []);
  vi.restoreAllMocks();
});

function feedOf(item: InboxItem) {
  return { rows: { [INBOX_SCOPE_KIND.TASK]: { [TASK]: [item] } } };
}

function drawnWords(control: TaskInboxControl): string[] {
  const item = control.board.open.find((each) => each.id === ITEM.id) ?? assert.fail("the item");

  return [
    ...(item.thread ?? []).map((message) => message.text),
    ...pendingRepliesOn(control.pendingReplies, item).map((reply) => reply.text),
  ];
}

async function answeredReply() {
  const reads = handHostReads({ items: feedOf(ITEM) });
  const sent: AgentInboxMessageParams[] = [];
  const answers: ((answer: AgentInboxMessagedView) => void)[] = [];

  const agents = agentsControl({
    agentIds: [AGENT],
    messageInbox: (params) => {
      sent.push(params);

      return new Promise((resolve) => answers.push(resolve));
    },
  });

  let control: TaskInboxControl | undefined;

  function Card() {
    useDraftsOwner(undefined);
    control = useTaskInbox({
      taskId: TASK,
      shown: false,
      waiting: false,
      readerId: READER.userId,
      agents,
    });

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(Card))));
  await settle();

  const drawn = () => drawnWords(control ?? assert.fail("the card read its inbox"));
  act(() => control?.onMessage(ITEM, { ...EMPTY_INBOX_DRAFT, note: WORDS }));
  await settle();
  assert.deepEqual(drawn().at(-1), WORDS, "the reply stands as it goes");

  const asked = sent[0] ?? assert.fail("the reply is sent");

  const landed: InboxItem = {
    ...ITEM,
    updatedAt: 5_000,
    thread: [
      ...(ITEM.thread ?? []),
      {
        id: "e1b2c3d4-0000-4000-8000-000000000031",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: READER,
        text: WORDS,
        clientKey: asked.clientKey,
        createdAt: 5_000,
      },
    ],
  };

  await act(async () => answers[0]?.({ item: landed }));
  await settle();
  assert.deepEqual(drawn().at(-1), WORDS, "the reply stands as the service answered it");

  return { reads, drawn, landed, inbox: () => control ?? assert.fail("the card read its inbox") };
}

test("a reply the service took stays on its thread, once, while the account's feed moves before it holds the reply, as the feed's card reads it", async () => {
  const { reads, drawn, landed } = await answeredReply();

  act(() => reads.deliverItems(feedOf({ ...ITEM, updatedAt: 5_000, unread: false })));
  await settle();
  assert.deepEqual(
    drawn().filter((words) => words === WORDS),
    [WORDS],
    "the reply stands while the feed has yet to hold it",
  );

  act(() => reads.deliverItems(feedOf(landed)));
  await settle();
  assert.deepEqual(
    drawn(),
    [ITEM.thread?.[0]?.text, WORDS],
    "once the feed holds it, it stands once",
  );
});

test("a reply the service took stays drawn as sent on its item as another read still carries it without the reply, until the feed holds it", async () => {
  const { reads, inbox, landed } = await answeredReply();

  const drawnOver = (item: InboxItem) => {
    const sent = inbox().sentOn(item);

    return {
      thread: (sent.thread ?? []).map((message) => message.text),
      sending: pendingRepliesOn(inbox().pendingReplies, sent).map((reply) => reply.text),
    };
  };

  assert.deepEqual(
    drawnOver(ITEM),
    { thread: [ITEM.thread?.[0]?.text, WORDS], sending: [] },
    "the reply stands as sent over a read that has yet to hold it",
  );

  act(() => reads.deliverItems(feedOf(landed)));
  await settle();
  assert.deepEqual(
    drawnOver(ITEM),
    { thread: [ITEM.thread?.[0]?.text], sending: [] },
    "once the feed holds it, it is let go of, so no stale read draws it again",
  );
});

test("a reply the service took is not drawn again on its item once the item left the feed and came back with its thread past the reply", async () => {
  const { reads, drawn } = await answeredReply();
  const other: InboxItem = { ...ITEM, id: "a1b2c3d4-0000-4000-8000-000000000002", key: "0002" };

  act(() => reads.deliverItems({ rows: { [INBOX_SCOPE_KIND.TASK]: { [TASK]: [other] } } }));
  await settle();

  const later = "The alert now fires at 90%.";

  const back: InboxItem = {
    ...ITEM,
    updatedAt: 9_000,
    thread: [
      {
        id: "f2b2c3d4-0000-4000-8000-000000000002",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: later,
        createdAt: 9_000,
      },
    ],
  };

  act(() => reads.deliverItems(feedOf(back)));
  await settle();
  assert.deepEqual(drawn(), [later], "the item stands as the feed carries it");
});

interface Told {
  readonly issues: unknown[];
  readonly lines: unknown[];
}

function recordingSentry(told: Told): ShownFailureSentry {
  return {
    captureException: (_error, hint) => {
      told.issues.push(hint.captureContext.tags["failure.code"]);

      return "";
    },
    logger: {
      warn: (_message, attributes) => told.lines.push(attributes["failure.code"]),
      error: (_message, attributes) => told.lines.push(attributes["failure.code"]),
    },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({
      getPropagationContext: () => ({ traceId: "0af7651916cd43dd8448eb211c80319c" }),
    }),
  };
}

test.each([
  {
    on: "a refusal the service named",
    answer: { failure: AGENT_CALL_FAILURE.NOT_FOUND },
    code: AGENT_CALL_FAILURE.NOT_FOUND,
  },
  {
    on: "a call the network dropped",
    answer: {
      failure: AGENT_CALL_FAILURE.UNANSWERED,
      cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
    },
    code: AGENT_CALL_FAILURE.UNANSWERED,
  },
])(
  "a reply not delivered for $on reports that failure, and opens no issue",
  async ({ answer, code }) => {
    handHostReads({ items: feedOf(ITEM) });
    const told: Told = { issues: [], lines: [] };

    const uninstall = installShownFailureReporter(
      (report) => sendShownFailure(recordingSentry(told), report),
      testQueryClientNow(),
    );

    const agents = agentsControl({
      agentIds: [AGENT],
      messageInbox: () => Promise.resolve(answer),
    });

    let control: TaskInboxControl | undefined;

    function Card() {
      useDraftsOwner(undefined);

      const inbox = useTaskInbox({
        taskId: TASK,
        shown: false,
        waiting: false,
        readerId: READER.userId,
        agents,
      });

      control = inbox;

      return createElement(HeldReplies, { inbox, item: ITEM, readerId: READER.userId });
    }

    try {
      const root = createRoot(document.body.appendChild(document.createElement("div")));
      roots.push(root);
      act(() => root.render(withQueryClient(createElement(Card))));
      await settle();

      act(() => control?.onMessage(ITEM, { ...EMPTY_INBOX_DRAFT, note: WORDS }));
      await settle();
    } finally {
      uninstall();
    }

    assert.deepEqual(told.lines, [code]);
    assert.deepEqual(told.issues, []);
  },
);

const KEPT_ACCOUNT = { id: READER.userId, email: "dana@example.com", name: READER.name };

function keepOnDevice(
  items: readonly InboxItem[] | undefined,
  unsent?: readonly DrawnMessageRow[],
): void {
  writeAppState({
    ...signedInAs(KEPT_ACCOUNT),
    ...(unsent === undefined ? undefined : { syncApplied: [SYNC_FAMILY.MESSAGES.switch] }),
    [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true },
    [LIVE_READ.POOL_ROWS]: {
      ...(items === undefined
        ? undefined
        : {
            [POOL_KIND.INBOX_THREAD]: {
              [POOL_INDEX.WHOLE]: {
                [KEPT_ACCOUNT.id]: {
                  rows: items.map((item) => ({ ...inboxRowOf(item), taskId: null })),
                },
              },
            },
          }),
      ...(unsent === undefined
        ? undefined
        : {
            [POOL_KIND.MESSAGE]: { [POOL_INDEX.OUTBOX]: { [KEPT_ACCOUNT.id]: { rows: unsent } } },
          }),
    },
  });
}

const ITEM_DRAFT = {
  kind: DRAFT_PLACE.INBOX,
  taskId: null,
  agentId: AGENT,
  itemId: ITEM.id,
} as const;

let draftedText = "";

async function ownKeptInbox(
  agents: ReturnType<typeof agentsControl>,
  kept: readonly InboxItem[] | undefined,
  unsent?: readonly DrawnMessageRow[],
) {
  fakeAppBridge({});
  testQueryClientNow().clear();
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.AGENTS_INBOX_UNSEND]: ({ itemId, clientKey }) => {
      const left = (unsent ?? []).filter(
        (row) => row.itemId !== itemId || (row.clientKey ?? row.id) !== clientKey,
      );

      keepOnDevice(kept, left);

      return Promise.resolve(undefined);
    },
  });
  keepOnDevice(kept, unsent);

  let control: TaskInboxControl | undefined;

  function Card() {
    useDraftsOwner(undefined);
    const drafted = useDraft(ITEM_DRAFT).draft;
    draftedText = drafted.text;
    control = useTaskInbox({
      taskId: undefined,
      agentId: AGENT,
      shown: true,
      waiting: false,
      readerId: READER.userId,
      agents,
    });

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => {
    root.render(
      withQueryClient(
        createElement(Fragment, null, createElement(LiveReadSubscription), createElement(Card)),
      ),
    );
  });
  await settle();

  return () => control ?? assert.fail("the card read its inbox");
}

test("an agent's own Inbox, on a session that keeps the Inbox on the device, draws the agent's kept threads", async () => {
  const inbox = await ownKeptInbox(agentsControl({ agentIds: [AGENT] }), [ITEM]);

  assert.deepEqual(
    inbox().board.open.map((item) => item.id),
    [ITEM.id],
  );
});

test("a reply the service took is not laid as the whole thread of a thread kept on the device as its digest", async () => {
  const answers: ((answer: AgentInboxMessagedView) => void)[] = [];
  const sent: AgentInboxMessageParams[] = [];

  const inbox = await ownKeptInbox(
    agentsControl({
      agentIds: [AGENT],
      messageInbox: (params) => {
        sent.push(params);

        return new Promise((resolve) => answers.push(resolve));
      },
    }),
    [ITEM],
  );

  const kept = inbox().board.open[0] ?? assert.fail("the kept thread");
  act(() => inbox().onMessage(kept, { ...EMPTY_INBOX_DRAFT, note: WORDS }));
  await settle();

  const landed: InboxItem = {
    ...ITEM,
    updatedAt: 5_000,
    thread: [
      ...(ITEM.thread ?? []),
      {
        id: "e1b2c3d4-0000-4000-8000-000000000031",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: READER,
        text: WORDS,
        clientKey: sent[0]?.clientKey ?? assert.fail("the reply is sent"),
        createdAt: 5_000,
      },
    ],
  };

  await act(async () => answers[0]?.({ item: landed }));
  await settle();
  keepOnDevice([landed]);
  await settle();

  assert.equal(inbox().board.open[0]?.thread, undefined);
});

test("an agent's own Inbox kept on the device reads until its feed answers, then stands read with none of the agent's threads", async () => {
  const inbox = await ownKeptInbox(agentsControl({ agentIds: [AGENT] }), undefined);
  const before = inbox().reading;

  keepOnDevice([{ ...ITEM, agentId: "agent-elsewhere" }]);
  await settle();

  assert.deepEqual(
    { before, after: inbox().reading, open: inbox().board.open.length },
    { before: true, after: false, open: 0 },
  );
});

test("an answer drawn on its thread before the service takes it stands once, never again as sending", () => {
  const question = ITEM.thread?.[0] ?? assert.fail("the question");

  const asking: InboxItem = {
    ...ITEM,
    needsReply: true,
    thread: [
      {
        ...question,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Raise it" }, { label: "Keep it" }],
          status: INBOX_ASK_STATUS.OPEN,
        },
      },
    ],
  };

  const answers = { ask: question.id, reply: INBOX_REPLY.CHOSE, choices: ["Raise it"] };
  const key = "e1b2c3d4-0000-4000-8000-000000000041";

  const drawn = inboxSendingDrawn(
    asking,
    [{ kind: INBOX_SENDING.REPLY, key, text: WORDS, answers, at: 2_000 }],
    READER,
  );

  const pending = new Map([
    [asking.id, [{ key, text: WORDS, attachments: [], answers, at: 2_000 }]],
  ]);

  assert.deepEqual(
    [
      ...(drawn.thread ?? []).map((message) => message.text),
      ...pendingRepliesOn(pending, drawn).map((reply) => reply.text),
    ].filter((words) => words === WORDS),
    [WORDS],
  );
});

test("an answer picked on an ask stands answered from the press, through a read that has yet to hold it", async () => {
  const question = ITEM.thread?.[0] ?? assert.fail("the question");

  const ask = {
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Raise it" }],
    status: INBOX_ASK_STATUS.OPEN,
  };

  const asking: InboxItem = { ...ITEM, thread: [{ ...question, ask }] };

  const reads = handHostReads({ items: feedOf(asking) });
  const agents = agentsControl({ agentIds: [AGENT], messageInbox: () => new Promise(() => {}) });
  let control: TaskInboxControl | undefined;

  function Card() {
    useDraftsOwner(undefined);
    control = useTaskInbox({
      taskId: TASK,
      shown: false,
      waiting: false,
      readerId: READER.userId,
      agents,
    });

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(Card))));
  await settle();
  const inbox = () => control ?? assert.fail("the card read its inbox");

  const open = () =>
    [...inbox().board.open, ...inbox().board.settled].flatMap((item) =>
      inboxAskingThread(item).filter((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN),
    ).length;

  const before = open();
  act(() => inbox().onMessage(asking, { ...EMPTY_INBOX_DRAFT, choices: ["Raise it"] }));
  await settle();
  const pressed = open();
  act(() => reads.deliverItems(feedOf({ ...asking, updatedAt: 4_000 })));
  await settle();

  assert.deepEqual([before, pressed, open()], [1, 0, 0]);
});

test("on a session that draws messages from the device, an Inbox reply and a thread start the service refused draw as not delivered on the item they were pressed from, and Delete lets the start go under its own key", async () => {
  const startKey = "c3d4e5f6-0000-4000-8000-000000000041";
  const refusal = { failure: AGENT_CALL_FAILURE.NOT_PERMITTED } as const;

  const sent = (id: string, fields: Partial<DrawnMessageRow>): DrawnMessageRow => ({
    ...messageRow(id, UNSEQUENCED),
    agentId: null,
    chatId: null,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: READER.userId,
    name: READER.name,
    ...fields,
  });

  const inbox = await ownKeptInbox(
    agentsControl({ agentIds: [AGENT] }),
    [ITEM],
    [
      sent("reply", {
        itemId: ITEM.id,
        clientKey: "key-reply",
        text: "Ship it",
        refused: refusal,
        attachments: [
          { name: "shot.png", mediaType: "image/png", url: "https://files.example/shot.png" },
        ],
      }),
      sent("start", {
        itemId: startKey,
        clientKey: startKey,
        text: "Split this out",
        refused: refusal,
        startedFrom: { itemId: ITEM.id, taskId: null },
      }),
      sent("sending", { itemId: ITEM.id, clientKey: "key-sending", text: WORDS }),
    ],
  );

  const drawn = inbox().board.open[0] ?? assert.fail("the kept thread");
  const undelivered = undeliveredRepliesOn(inbox(), drawn);
  act(() => inbox().onDropUndelivered(startKey));
  await settle();

  assert.deepEqual(
    {
      undelivered: undelivered.map((reply) => [
        reply.text,
        reply.startsThread === true,
        filesLost(reply),
      ]),
      pending: pendingRepliesOn(inbox().pendingReplies, drawn).map((reply) => reply.text),
      left: undeliveredRepliesOn(inbox(), drawn).map((reply) => reply.text),
    },
    {
      undelivered: [
        ["Ship it", false, true],
        ["Split this out", true, false],
      ],
      pending: [WORDS],
      left: ["Ship it"],
    },
  );
});

test("on a session that draws messages from the device, a reply the host never took draws as not delivered with the draft left empty, and Retry sends it under its own key, while one the host kept stays only in the outbox", async () => {
  const sent: AgentInboxMessageParams[] = [];
  const answers: ((answer: AgentInboxMessagedView) => void)[] = [];

  const inbox = await ownKeptInbox(
    agentsControl({
      agentIds: [AGENT],
      messageInbox: (params) => {
        sent.push(params);

        return sent.length === 1
          ? Promise.reject(new Error("the host is gone"))
          : new Promise((resolve) => answers.push(resolve));
      },
    }),
    [ITEM],
    [],
  );

  const drawn = inbox().board.open[0] ?? assert.fail("the kept thread");
  act(() => inbox().onMessage(drawn, { ...EMPTY_INBOX_DRAFT, note: WORDS }));
  await settle();
  const drafted = draftedText;
  const line = undeliveredRepliesOn(inbox(), drawn)[0] ?? assert.fail("the undelivered reply");
  const key = sent[0]?.clientKey ?? assert.fail("the reply is sent");

  act(() => inbox().onRetryUndelivered(drawn, line));
  keepOnDevice(
    [ITEM],
    [
      {
        ...messageRow(key, UNSEQUENCED),
        itemId: ITEM.id,
        agentId: null,
        chatId: null,
        clientKey: key,
        text: WORDS,
        refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
      },
    ],
  );
  await act(async () => answers[0]?.({ failure: AGENT_CALL_FAILURE.UNANSWERED }));
  await settle();

  assert.deepEqual(
    {
      drafted,
      shown: line.text,
      again: sent[1]?.clientKey === key,
      kept: draftedText,
      why: undeliveredRepliesOn(inbox(), drawn).map((reply) => reply.why),
    },
    { drafted: "", shown: WORDS, again: true, kept: "", why: [UNHEARD_UNDELIVERED] },
  );
});

test("on a session that draws messages from the device, a failed reply the panel saved before the switch still draws, and Retry sends it once as a reply acknowledging the notice it stands on, while Retry on a refused start sends no reply", async () => {
  const sent: AgentInboxMessageParams[] = [];
  const startKey = "c3d4e5f6-0000-4000-8000-000000000042";

  const saved = {
    key: "d4e5f6a7-0000-4000-8000-000000000043",
    taskId: null,
    itemId: ITEM.id,
    text: "Ship it",
    attachments: [],
    files: 0,
    at: 1_500,
    why: UNHEARD_UNDELIVERED,
    failed: { failure: AGENT_CALL_FAILURE.UNANSWERED },
  };

  undeliveredReplies.set(() => [saved]);

  const inbox = await ownKeptInbox(
    agentsControl({
      agentIds: [AGENT],
      messageInbox: (params) => {
        sent.push(params);

        return new Promise(() => undefined);
      },
    }),
    [ITEM],
    [
      {
        ...messageRow("start", UNSEQUENCED),
        itemId: startKey,
        agentId: null,
        chatId: null,
        clientKey: startKey,
        text: "Split this out",
        refused: { failure: AGENT_CALL_FAILURE.NOT_PERMITTED },
        startedFrom: { itemId: ITEM.id, taskId: null },
      },
    ],
  );

  const drawn = inbox().board.open[0] ?? assert.fail("the kept thread");
  const shown = undeliveredRepliesOn(inbox(), drawn);

  for (const reply of shown) act(() => inbox().onRetryUndelivered(drawn, reply));
  await settle();

  assert.deepEqual(
    {
      shown: shown.map((reply) => reply.text),
      sent: sent.map(({ clientKey, text, revision }) => ({ clientKey, text, revision })),
    },
    {
      shown: ["Split this out", "Ship it"],
      sent: [{ clientKey: saved.key, text: "Ship it", revision: ITEM.revision }],
    },
  );
});

test("on a session that draws messages from the device, a refused start the panel saved stops drawing as not delivered once the thread it started stands", async () => {
  const startKey = "e5f6a7b8-0000-4000-8000-000000000044";

  undeliveredReplies.set(() => [
    {
      key: startKey,
      taskId: null,
      itemId: ITEM.id,
      text: "Split this out",
      attachments: [],
      files: 0,
      at: 1_500,
      why: UNHEARD_UNDELIVERED,
      failed: { failure: AGENT_CALL_FAILURE.UNANSWERED },
      startsThread: true,
    },
  ]);

  const started: InboxItem = {
    ...ITEM,
    id: startKey,
    key: "0044",
    title: "Split this out",
    thread: [
      {
        id: "f6a7b8c9-0000-4000-8000-000000000045",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: READER,
        text: "Split this out",
        clientKey: startKey,
        createdAt: 2_000,
      },
    ],
    postedAt: 2_000,
    updatedAt: 2_000,
  };

  const inbox = await ownKeptInbox(agentsControl({ agentIds: [AGENT] }), [ITEM, started], []);
  const drawn = inbox().board.open.find((item) => item.id === ITEM.id) ?? assert.fail("the item");

  assert.deepEqual(
    undeliveredRepliesOn(inbox(), drawn).map((reply) => reply.text),
    [],
  );
});

test("on a session that draws messages from the device, a reply the service refused before the host's row reached the window draws as not delivered once, and never goes back to the draft", async () => {
  const sent: AgentInboxMessageParams[] = [];

  const inbox = await ownKeptInbox(
    agentsControl({
      agentIds: [AGENT],
      messageInbox: (params) => {
        sent.push(params);

        return Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_PERMITTED });
      },
    }),
    [ITEM],
    [],
  );

  const drawn = inbox().board.open[0] ?? assert.fail("the kept thread");
  act(() => inbox().onMessage(drawn, { ...EMPTY_INBOX_DRAFT, note: WORDS }));
  await settle();
  const drafted = draftedText;
  const shown = undeliveredRepliesOn(inbox(), drawn).map((reply) => reply.text);
  const clientKey = sent[0]?.clientKey ?? assert.fail("the send");

  await act(async () => {
    keepOnDevice(
      [ITEM],
      [
        {
          ...messageRow("refused", UNSEQUENCED),
          itemId: ITEM.id,
          agentId: null,
          chatId: null,
          clientKey,
          text: WORDS,
          refused: { failure: AGENT_CALL_FAILURE.NOT_PERMITTED },
        },
      ],
    );
  });
  await settle();

  assert.deepEqual(
    {
      drafted,
      shown,
      noted: inbox().notes.get(ITEM.id)?.failure,
      kept: draftedText,
      shownAfter: undeliveredRepliesOn(inbox(), drawn).map((reply) => reply.text),
    },
    {
      drafted: "",
      shown: [WORDS],
      noted: AGENT_CALL_FAILURE.NOT_PERMITTED,
      kept: "",
      shownAfter: [WORDS],
    },
  );
});

test("with messages drawn from the service, Retry on a thread start the panel saved sends it as it always has", async () => {
  const sent: AgentInboxMessageParams[] = [];

  undeliveredReplies.set(() => [
    {
      key: "f7a8b9c0-0000-4000-8000-000000000046",
      taskId: null,
      itemId: ITEM.id,
      text: "Split this out",
      attachments: [],
      files: 0,
      at: 1_500,
      why: UNHEARD_UNDELIVERED,
      failed: { failure: AGENT_CALL_FAILURE.UNANSWERED },
      startsThread: true,
    },
  ]);

  const inbox = await ownKeptInbox(
    agentsControl({
      agentIds: [AGENT],
      messageInbox: (params) => {
        sent.push(params);

        return new Promise(() => undefined);
      },
    }),
    [ITEM],
  );

  const drawn = inbox().board.open[0] ?? assert.fail("the kept thread");

  for (const reply of undeliveredRepliesOn(inbox(), drawn)) {
    act(() => inbox().onRetryUndelivered(drawn, reply));
  }

  await settle();

  assert.deepEqual(
    sent.map(({ text }) => text),
    ["Split this out"],
  );
});

test("with messages drawn from the service, Retry on a failed reply saved without a revision sends it acknowledging the notice it stands on", async () => {
  const sent: AgentInboxMessageParams[] = [];

  undeliveredReplies.set(() => [
    {
      key: "a8b9c0d1-0000-4000-8000-000000000047",
      taskId: null,
      itemId: ITEM.id,
      text: WORDS,
      attachments: [],
      files: 0,
      at: 1_500,
      why: UNHEARD_UNDELIVERED,
      failed: { failure: AGENT_CALL_FAILURE.UNANSWERED },
    },
  ]);

  const inbox = await ownKeptInbox(
    agentsControl({
      agentIds: [AGENT],
      messageInbox: (params) => {
        sent.push(params);

        return new Promise(() => undefined);
      },
    }),
    [ITEM],
  );

  const drawn = inbox().board.open[0] ?? assert.fail("the kept thread");
  const line = undeliveredRepliesOn(inbox(), drawn)[0] ?? assert.fail("the failed reply");
  act(() => inbox().onRetryUndelivered(drawn, line));
  await settle();

  expect(sent.map(({ text, revision }) => ({ text, revision }))).toEqual([
    { text: WORDS, revision: ITEM.revision },
  ]);
});

test.each([
  { from: "the service", unsent: undefined },
  { from: "the device", unsent: [] },
])(
  "with messages drawn from $from, a refused reply is noted and kept as not delivered, and lands once on Retry",
  async ({ unsent }) => {
    const sent: AgentInboxMessageParams[] = [];
    const settled: boolean[] = [];

    const inbox = await ownKeptInbox(
      agentsControl({
        agentIds: [AGENT],
        messageInbox: (params) => {
          sent.push(params);

          if (sent.length === 1)
            return Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_PERMITTED });

          return Promise.resolve({
            item: {
              ...ITEM,
              updatedAt: 5_000,
              thread: [
                ...(ITEM.thread ?? []),
                {
                  id: "e1b2c3d4-0000-4000-8000-000000000048",
                  author: INBOX_MESSAGE_AUTHOR.MEMBER,
                  member: READER,
                  text: WORDS,
                  clientKey: params.clientKey,
                  createdAt: 5_000,
                },
              ],
            },
          });
        },
      }),
      [ITEM],
      unsent,
    );

    const drawn = inbox().board.open[0] ?? assert.fail("the kept thread");
    act(() =>
      inbox().onMessage(drawn, { ...EMPTY_INBOX_DRAFT, note: WORDS }, (taken) =>
        settled.push(taken),
      ),
    );
    await settle();
    const noted = inbox().notes.get(ITEM.id)?.failure;
    const line = undeliveredRepliesOn(inbox(), drawn)[0] ?? assert.fail("the refused reply");

    act(() => inbox().onRetryUndelivered(drawn, line));
    await settle();
    const landed = drawnWords(inbox());
    act(() =>
      inbox().onMessage(drawn, { ...EMPTY_INBOX_DRAFT, note: "Next" }, (taken) =>
        settled.push(taken),
      ),
    );
    await settle();

    assert.deepEqual(
      {
        settled,
        noted,
        refused: line.text,
        again: sent[1]?.clientKey === sent[0]?.clientKey,
        left: undeliveredReplies.store.state,
        landed,
      },
      {
        settled: [false, true],
        noted: AGENT_CALL_FAILURE.NOT_PERMITTED,
        refused: WORDS,
        again: true,
        left: [],
        landed: [ITEM.thread?.[0]?.text, WORDS],
      },
    );
  },
);
