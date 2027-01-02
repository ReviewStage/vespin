// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ORPCError } from "@orpc/client";
import type { AgentPendingApproval } from "@repo/features/agent-approval-wire";
import { BOOT_FAILURE, BOOT_PHASE } from "@repo/features/agent-boot";
import { bootStartingWords } from "@repo/features/agent-boot-words";
import { REWIND_WORDS } from "@repo/features/agent-rewind-model";
import {
  AGENT_CALL_FAILURE,
  type AgentChatSendParams,
  type AgentInboxMessageParams,
  INBOX_SCOPE_KIND,
} from "@repo/features/agent-view";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BRIEF,
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTurn,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { inboxItemOfRow, inboxRowOf } from "@repo/features/inbox-digest";
import { INBOX_EVENT_WORDS } from "@repo/features/inbox-list-model";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxAnswers,
  type InboxAskStatus,
  type InboxItem,
  type InboxMessage,
  SETUP_CARD,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { chatAsksByMessage } from "@repo/features/manager-chat-ask";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import {
  CHAT_EDIT_WORDS,
  CHAT_RUN_ALONE,
  CHAT_THREAD_RESOLVE_WORDS,
  CHAT_THREAD_WORDS,
  resolvedThreadsWords,
} from "@repo/features/manager-chat-view";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { READ_MARK } from "@repo/features/read-mark";
import { FAILURE_SURFACE, sendShownFailure } from "@repo/features/shown-failure";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { VERB } from "@repo/features/words";
import { WORKSPACE_SETUP_KEY } from "@repo/features/workspace-setup-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppHostRead } from "@repo/host/app-state";
import { ACT_ERROR } from "@repo/host/contract";
import { POOL_INDEX, POOL_KIND, type PoolKindRows, UNSEQUENCED } from "@repo/host/pool-rows";
import { TRACE_TRIGGER } from "@repo/ui";
import { MESSAGE_ROLE, TURN_STATUS, type TurnStatus } from "@repo/wire";
import { act, createElement, createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { SIDE_BUNDLES } from "../bundle-loader.js";
import { DRAFT_PLACE, useDraftsOwner, useDraftWriter } from "../composer-drafts.js";
import { installShownFailureReporter } from "../failure-report.js";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { type FakeActPort, fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState, writeExperiments } from "../testing/app-state.js";
import { settleWindow } from "../testing/app-window.js";
import { installEditorLayout, pressInComposer, typeInComposer } from "../testing/composer.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { liveStreams } from "../testing/live-streams.js";
import { threadRow } from "../testing/manager-threads.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { stagedChatReads } from "../testing/staged-chats.js";
import { agentsControl, pushedTranscripts } from "../testing/tasks-control.js";
import { agentName } from "./agent-model.js";
import { ThreadReplies } from "./channel-message.js";
import { CHIEF_START } from "./chief-welcome-model.js";
import {
  AsksInThreadProvider,
  ChatMessageAsk,
  type ManagerAsks,
  ManagerAsksProvider,
} from "./manager-chat-ask.js";
import { ManagerChatTab, ManagerThreadBox, ManagerThreadTab } from "./manager-chat-tab.js";
import { ThreadDoorsProvider, ThreadResolveButton, ThreadSummary } from "./manager-chat-threads.js";
import { MessageRevealProvider } from "./message-links.js";
import type { AgentsControl } from "./use-agents.js";
import { useTaskInbox } from "./use-task-inbox.js";

const MANAGER = "2185d442-8e33-44f1-8765-51e918ffa629";

const FAILED_BOOT: AgentSummary = {
  id: MANAGER,
  taskId: null,
  kind: AGENT_KIND.MANAGER,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Chief of Staff",
  createdAt: 1_000,
  status: AGENT_STATUS.FAILED,
  turnId: null,
  brief: AGENT_BRIEF.BLANK,
};

const SAID: ManagerChatLiveMessage = {
  id: "00000002",
  seq: 2,
  clientKey: "key-00000002",
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Chief of Staff",
  text: "Here's your week.",
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 2_000,
  editedAt: null,
};

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

test("a Manager whose first launch failed says it by its boot alone, never as an agent that never started", async () => {
  installScrollIntoView();
  handState({}, stagedChatReads({ chats: { [MANAGER]: { rows: { messages: [] } } } }));

  pushedTranscripts(() => [
    {
      messages: [],
      cursor: "0:0",
      status: AGENT_STATUS.FAILED,
      title: null,
      boot: { phase: BOOT_PHASE.FAILED, since: 2_000, failure: BOOT_FAILURE.NO_RESPONSE },
    },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: FAILED_BOOT,
          control: agentsControl({ agents: [FAILED_BOOT] }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  const text = container.textContent ?? "";
  assert.ok(text.includes("Couldn't start the machine: it stopped answering."), text);
  assert.ok(!text.includes("never started"), text);
});

test("a Manager on a host VM whose Mac went to sleep ends its chat on the Mac's name", async () => {
  installScrollIntoView();
  handState({}, stagedChatReads({ chats: { [MANAGER]: { rows: { messages: [] } } } }));
  const asleep: AgentSummary = { ...FAILED_BOOT, turnId: "turn-1" };

  pushedTranscripts(() => [
    {
      messages: [],
      cursor: "0:0",
      status: AGENT_STATUS.FAILED,
      title: null,
      failureReason: AGENT_FAILURE.SANDBOX,
      hostAsleep: { host: "Studio Mac" },
    },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: asleep,
          control: agentsControl({ agents: [asleep] }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  const text = container.textContent ?? "";
  assert.ok(text.includes("Studio Mac is asleep or offline"), text);
});

test("a Manager's chat whose device read failed says so with a retry rather than loading on", async () => {
  installScrollIntoView();
  handState(
    {},
    {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { failed: true } } },
      },
    },
  );

  pushedTranscripts(() => []);

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  const manager = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: manager,
          control: agentsControl({ agents: [manager] }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  const retry = [...container.querySelectorAll("button")].find((button) =>
    [button.textContent, button.getAttribute("aria-label")].includes(VERB.TRY_AGAIN),
  );

  assert.ok(retry !== undefined, container.innerHTML);

  const reread = vi.spyOn(fakeActPortCalls(), ACT_KIND.POOL_ROWS_RETRY);
  await act(async () => retry.click());
  await settle();

  assert.deepEqual(reread.mock.calls.at(-1)?.[0], {
    kind: POOL_KIND.MESSAGE,
    index: POOL_INDEX.CHAT,
    value: MANAGER,
  });
});

type Message = PoolKindRows[typeof POOL_KIND.MESSAGE];

function kept(id: string, chatId: string, seq: number, fields: Partial<Message>): Message {
  return {
    id,
    itemId: null,
    agentId: MANAGER,
    chatId,
    seq,
    clientKey: `key-${id}`,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    userId: null,
    name: "Chief of Staff",
    text: "",
    ask: null,
    answers: null,
    addresseeId: null,
    addresseeName: null,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    growing: false,
    createdAt: 1_800_000_000_000 + seq,
    editedAt: null,
    reactionKinds: [],
    reactionCounts: [],
    reactionsReacted: [],
    reactionEmoji: [],
    reactorKinds: [],
    reactorNames: [],
    reactorUserIds: [],
    pinnedAt: null,
    pinnedByName: null,
    thread: null,
    slackMirrored: false,
    files: [],
    topLevel: true,
    ...fields,
  };
}

type DeviceThreads = Readonly<Record<string, AppHostRead<readonly Message[]>>>;

async function threadOnDevice(
  chat: readonly Message[],
  thread: DeviceThreads,
  acts: Partial<FakeActPort> = {},
) {
  installScrollIntoView();
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
  const gone = vi.fn();

  handState(
    {},
    {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: chat } } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: thread },
    },
  );
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const marked = vi.fn(() => Promise.resolve({}));
  Object.assign(fakeActPortCalls(), { [ACT_KIND.AGENTS_MARK_READ]: marked, ...acts });

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  await act(async () =>
    rendered.render(
      withQueryClient(
        createElement(ManagerThreadTab, {
          chatBeside: false,
          agent: manager,
          control: agentsControl({ agents: [manager] }),
          shown: true,
          root: "a1b2c3d4",
          onGone: gone,
        }),
      ),
    ),
  );
  await settle();

  return { container, text: container.textContent ?? "", gone, marked };
}

test("a thread opened under sync-messages draws its root and replies from the device's read of that thread, though the chat's window doesn't hold its root", async () => {
  installScrollIntoView();

  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };

  const root = kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
    text: "Cut the release tonight?",
  });

  const reply = kept("5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31", "e5f6a7b8", 2, {
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    text: "Yes, after the last fix lands.",
    threadRoot: "a1b2c3d4",
    topLevel: false,
  });

  handState(
    {},
    {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [] } } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: { a1b2c3d4: { rows: [reply, root] } } },
    },
  );
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  await act(async () =>
    rendered.render(
      withQueryClient(
        createElement(ManagerThreadTab, {
          chatBeside: false,
          agent: manager,
          control: agentsControl({ agents: [manager] }),
          shown: true,
          root: "a1b2c3d4",
        }),
      ),
    ),
  );
  await settle();

  const text = container.textContent ?? "";
  assert.ok(text.includes("Cut the release tonight?"), text);
  assert.ok(text.includes("Yes, after the last fix lands."), text);
});

test.each<{ read: string; thread: DeviceThreads }>([
  { read: "is not read yet", thread: {} },
  { read: "holds none of its rows yet", thread: { a1b2c3d4: { rows: [], kept: true } } },
])(
  "a thread whose device read $read draws the root its chat holds and says its replies are loading",
  async ({ thread }) => {
    const { text, gone } = await threadOnDevice(
      [
        kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
          text: "Cut the release tonight?",
          thread: { count: 2, lastAt: null, repliers: [], asked: [] },
        }),
      ],
      thread,
    );

    expect(text).toContain("Cut the release tonight?");
    expect(text).toContain(CHAT_THREAD_WORDS.READING);
    expect(gone).not.toHaveBeenCalled();
  },
);

const NEW_LINE = ".ui-new-messages-rule";

const EARLIER_MESSAGES = "Earlier messages";

const THREAD_REPLY = {
  text: "Yes, after the last fix lands.",
  threadRoot: "a1b2c3d4",
  topLevel: false,
} as const;

const ANSWERED_ASK = {
  ...THREAD_REPLY,
  itemId: "3c9e7a10-2b4d-4f6e-8a1c-5d7f9b0e2a4c",
  settlesAsk: true,
} as const;

test.each<{ held: string; count: number | null; replies: readonly Message[]; earlier: boolean }>([
  { held: "no replies", count: null, replies: [], earlier: false },
  {
    held: "every reply",
    count: 2,
    replies: [kept("reply-3", "c3", 3, THREAD_REPLY), kept("reply-2", "c2", 2, THREAD_REPLY)],
    earlier: false,
  },
  {
    held: "every reply, one of them an ask's withdraw note",
    count: 2,
    replies: [kept("note-3", "c3", 3, ANSWERED_ASK), kept("reply-2", "c2", 2, THREAD_REPLY)],
    earlier: false,
  },
  {
    held: "fewer replies than its root counts",
    count: 2,
    replies: [kept("reply-3", "c3", 3, THREAD_REPLY)],
    earlier: true,
  },
  {
    held: "fewer replies than its root counts beside an answer the count leaves out",
    count: 2,
    replies: [
      kept("answer-4", "c4", 4, { ...ANSWERED_ASK, author: INBOX_MESSAGE_AUTHOR.MEMBER }),
      kept("reply-3", "c3", 3, THREAD_REPLY),
    ],
    earlier: true,
  },
])(
  "a thread whose device holds $held says it has earlier messages: $earlier",
  async ({ count, replies, earlier }) => {
    const root = kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
      text: "Cut the release tonight?",
      thread: count === null ? null : { count, lastAt: null, repliers: [], asked: [] },
    });

    const { text } = await threadOnDevice([root], { a1b2c3d4: { rows: [...replies, root] } });

    expect(text).toContain("Cut the release tonight?");
    expect(text.includes(EARLIER_MESSAGES)).toBe(earlier);
  },
);

async function reachEarlier(container: HTMLElement): Promise<void> {
  const log = container.querySelector("[role='log']") ?? assert.fail("the thread's log stands");

  await act(async () => {
    log.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
  });
  await settle();
}

const LONG_THREAD_ROOT = kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
  text: "Cut the release tonight?",
  thread: { count: 60, lastAt: null, repliers: [], asked: [] },
});

const LONG_THREAD = {
  a1b2c3d4: { rows: [kept("reply-61", "c61", 61, THREAD_REPLY), LONG_THREAD_ROOT] },
};

test("reaching Earlier messages in a device's thread reads its older replies from the device's pool, and the line goes once the pool holds the thread's start", async () => {
  const { container, text } = await threadOnDevice([LONG_THREAD_ROOT], LONG_THREAD);
  expect(text).toContain(EARLIER_MESSAGES);

  const pooled = vi.fn<FakeActPort[typeof ACT_KIND.POOL_THREAD_OLDER]>(() =>
    Promise.resolve({ more: false }),
  );

  Object.assign(fakeActPortCalls(), {
    [ACT_KIND.POOL_THREAD_OLDER]: pooled,
  });

  await reachEarlier(container);

  expect(pooled.mock.calls.map(([asked]) => asked)).toEqual([
    { agentId: MANAGER, root: "a1b2c3d4" },
  ]);
  expect(container.textContent).not.toContain(EARLIER_MESSAGES);
});

test("a device's thread whose older replies could not be read says so, and its retry reads the pool again", async () => {
  const { container } = await threadOnDevice([LONG_THREAD_ROOT], LONG_THREAD);
  const pooled = vi.fn(() => Promise.reject(new Error("offline")));
  Object.assign(fakeActPortCalls(), { [ACT_KIND.POOL_THREAD_OLDER]: pooled });

  await reachEarlier(container);

  const retry = [...container.querySelectorAll("button")].find((button) =>
    [button.textContent, button.getAttribute("aria-label")].includes(VERB.TRY_AGAIN),
  );

  assert.ok(retry !== undefined, container.innerHTML);
  await act(async () => retry.click());
  await settle();

  expect(pooled).toHaveBeenCalledTimes(2);
});

test("a device's thread whose older replies met no network is logged with that cause, never sent as an issue", async () => {
  const { container } = await threadOnDevice([LONG_THREAD_ROOT], LONG_THREAD);

  const offline = {
    _tag: FAILURE_FACT.HOSTED_UNANSWERED,
    fault: "network",
  } satisfies FailureFacts;

  Object.assign(fakeActPortCalls(), {
    [ACT_KIND.POOL_THREAD_OLDER]: () =>
      Promise.reject(new ORPCError(ACT_ERROR.REFUSED, { data: offline })),
  });

  const issues: unknown[] = [];
  const logged: unknown[] = [];

  const uninstall = installShownFailureReporter(
    (report) =>
      sendShownFailure(
        {
          captureException: (error) => {
            issues.push(error);

            return "";
          },
          logger: {
            warn: (_message, attributes) => logged.push(attributes),
            error: (_message, attributes) => logged.push(attributes),
          },
          getActiveSpan: () => undefined,
          getCurrentScope: () => ({
            getPropagationContext: () => ({ traceId: "0af7651916cd43dd8448eb211c80319c" }),
          }),
        },
        report,
      ),
    testQueryClientNow(),
  );

  try {
    await reachEarlier(container);
  } finally {
    uninstall();
  }

  expect(logged).toEqual([
    expect.objectContaining({
      "failure.surface": FAILURE_SURFACE.AGENT_TRANSCRIPT_OLDER_READ,
      "failure.code": "network",
      "agent.id": MANAGER,
    }),
  ]);
  expect(issues).toEqual([]);
});

test("a thread's reply box shows the reply the host streams for that thread, and follows it as it changes", async () => {
  const { open, follow } = liveStreams<typeof ACT_KIND.AGENTS_SUGGESTION_FOLLOW>();
  const asked = vi.fn<(key: { readonly agentId: string }) => void>();

  const { container } = await threadOnDevice(
    [],
    {
      a1b2c3d4: {
        rows: [
          kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
            text: "Cut the release tonight?",
          }),
        ],
      },
    },
    {
      [ACT_KIND.AGENTS_SUGGESTION_FOLLOW]: (key) => {
        asked(key);

        return Promise.resolve(follow());
      },
    },
  );

  const ghost = () => container.querySelector(".agent-composer-suggestion")?.textContent;

  const stream = async (threadRoot: string, text: string) => {
    await act(async () => {
      for (const tell of open) {
        await tell({
          slice: LIVE_READ.AGENT_SUGGESTION,
          read: { rows: [{ threadRoot, text }] },
        });
      }
    });
    await settle();
  };

  expect(asked).toHaveBeenCalledExactlyOnceWith({ agentId: MANAGER });
  expect(ghost()).toBeUndefined();

  await stream("a1b2c3d4", "Merge it.");
  await vi.waitFor(() => expect(ghost()).toBe("Merge it."));

  await stream("a1b2c3d4", "Ship it.");
  await vi.waitFor(() => expect(ghost()).toBe("Ship it."));

  await stream("e5f6a7b8", "Another thread's reply.");
  await vi.waitFor(() => expect(ghost()).toBeUndefined());
});

test("a thread is gone only once the service confirmed the device's empty read of it", async () => {
  const painted = await threadOnDevice([], { a1b2c3d4: { rows: [], kept: true } });
  expect(painted.gone).not.toHaveBeenCalled();
  expect(painted.text).not.toContain(CHAT_THREAD_WORDS.GONE);

  const confirmed = await threadOnDevice([], { a1b2c3d4: { rows: [] } });
  expect(confirmed.gone).toHaveBeenCalled();
});

test("a thread draws the replies the device kept, and is marked read only once the service confirmed them", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);

  const rows = [
    kept("5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31", "e5f6a7b8", 2, {
      text: "Yes, after the last fix lands.",
      threadRoot: "a1b2c3d4",
      topLevel: false,
    }),
    kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
      text: "Cut the release tonight?",
      thread: { count: 1, lastAt: null, repliers: [], asked: [] },
    }),
  ];

  const painted = await threadOnDevice([], { a1b2c3d4: { rows, kept: true } });
  expect(painted.text).toContain("Yes, after the last fix lands.");
  expect(painted.text).not.toContain(CHAT_THREAD_WORDS.READING);
  expect(painted.marked).not.toHaveBeenCalled();

  const confirmed = await threadOnDevice([], { a1b2c3d4: { rows } });
  expect(confirmed.marked).toHaveBeenCalled();
});

test("a reply still sending in an Inbox thread card joins the reader's own reply above it, and one that failed keeps its own header", async () => {
  installScrollIntoView();

  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };

  const root = kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
    text: "Cut the release tonight?",
  });

  const dana = {
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    threadRoot: "a1b2c3d4",
    topLevel: false,
  } as const;

  const first = kept("5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31", "e5f6a7b8", 2, {
    ...dana,
    text: "Yes, after the last fix lands.",
  });

  const second = kept("7a3f9c62-4d1e-4b8a-9c05-3e6f8a1b2c47", "", UNSEQUENCED, {
    ...dana,
    text: "And tag it 0.61.",
    createdAt: first.createdAt + 30_000,
  });

  const third = kept("9c4e1a73-5f2b-4c9d-8e16-4f7a9b2c3d58", "", UNSEQUENCED, {
    ...dana,
    text: "Ship it anyway.",
    createdAt: first.createdAt + 60_000,
    refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
  });

  handState(
    {},
    {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [] } } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: { a1b2c3d4: { rows: [third, second, first, root] } } },
    },
  );
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  await act(async () =>
    rendered.render(
      withQueryClient(
        createElement(ManagerThreadBox, {
          alone: false,
          agent: manager,
          control: agentsControl({ agents: [manager], me: "user-dana" }),
          shown: false,
          root: "a1b2c3d4",
          messages: [root.id, first.id],
          replyScope: createRef<HTMLElement>(),
          landed: new Set([`key-${root.id}`, `key-${first.id}`]),
          runBefore: {
            authorKind: MANAGER_CHAT_AUTHOR.PERSON,
            authorUserId: "user-dana",
            createdAt: first.createdAt,
          },
        }),
      ),
    ),
  );
  await settle();

  const lineOf = (words: string) =>
    [...container.querySelectorAll(".ui-channel-message")].find((each) =>
      each.textContent?.includes(words),
    );

  const sending = lineOf("And tag it 0.61.");
  const failed = lineOf("Ship it anyway.");

  assert.ok(sending !== undefined && failed !== undefined, container.textContent ?? "");
  assert.ok(sending.hasAttribute("data-continues"), sending.outerHTML);
  assert.ok(!failed.hasAttribute("data-continues"), failed.outerHTML);
});

const ASKED_ITEM_ID = "3c9e7a10-2b4d-4f6e-8a1c-5d7f9b0e2a4c";

function askedRow(
  id: string,
  seq: number,
  text: string,
  option: string,
  item: NonNullable<Message["item"]>,
  status: InboxAskStatus = INBOX_ASK_STATUS.OPEN,
): Message {
  return kept(id, "", seq, {
    itemId: ASKED_ITEM_ID,
    agentId: null,
    chatId: null,
    text,
    ask: { type: INBOX_ASK.DECIDE, status, options: [{ label: option }] },
    item,
  });
}

function WithAsks({
  control,
  listed = [],
  children,
}: {
  control: AgentsControl;
  listed?: readonly InboxItem[];
  children?: ReactNode;
}): ReactNode {
  useDraftsOwner(undefined);

  const inbox = useTaskInbox({
    taskId: undefined,
    agentId: MANAGER,
    shown: false,
    waiting: false,
    readerId: "user-dana",
    agents: control,
  });

  const asks: ManagerAsks = {
    byMessage: chatAsksByMessage(listed.map(inbox.sentOn), MANAGER),
    inbox,
    agents: control,
    readerId: "user-dana",
    workspaceId: "workspace-1",
    onResolve: () => undefined,
  };

  return createElement(ManagerAsksProvider, { value: asks }, children);
}

async function threadWithAsks(
  rows: readonly Message[],
  outbox: readonly Message[] = [],
  listed: readonly InboxItem[] = [],
  keptMessages: readonly InboxMessage[] = [],
): Promise<string> {
  installScrollIntoView();

  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };

  const root = kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
    text: "Cut the release tonight?",
  });

  handState(
    {},
    {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: {
          [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [] } },
          [POOL_INDEX.OUTBOX]: { "user-dana": { rows: outbox } },
        },
        [POOL_KIND.INBOX_MESSAGE]: {
          [POOL_INDEX.THREAD]: {
            [ASKED_ITEM_ID]: {
              rows: keptMessages.map((message) => ({ ...message, threadId: ASKED_ITEM_ID })),
            },
          },
        },
      },
      ...(keptMessages.length === 0
        ? undefined
        : {
            [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} }, stored: true },
          }),
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: { a1b2c3d4: { rows: [...rows, root] } } },
    },
  );
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);
  const control = agentsControl({ agents: [manager], me: "user-dana" });

  await act(async () =>
    rendered.render(
      withQueryClient(
        createElement(
          WithAsks,
          { control, listed },
          createElement(ManagerThreadTab, {
            chatBeside: false,
            agent: manager,
            control,
            shown: true,
            root: "a1b2c3d4",
          }),
        ),
      ),
    ),
  );
  await settle();

  return container.textContent ?? "";
}

test("a thread opened under sync-messages draws a resolve of an ask from the device's rows, though the Inbox no longer holds its item", async () => {
  const text = await threadWithAsks([
    askedRow("7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d", 3, "Cut the release tonight?", "Cut it", {
      id: ASKED_ITEM_ID,
      key: "a1b2c3d4",
      title: "Cut the release tonight?",
      revision: 2,
      status: INBOX_STATUS.CLOSED,
      closedReason: null,
      closedBy: { userId: "user-dana", name: "Dana" },
      settledAt: 1_800_000_000_009,
      updatedAt: 1_800_000_000_009,
    }),
  ]);

  assert.ok(text.includes("Cut the release tonight?"), text);
  assert.ok(text.includes(INBOX_EVENT_WORDS.RESOLVED), text);
});

test.each<{
  readonly type: string;
  readonly ask: NonNullable<Message["ask"]>;
  readonly answers: Omit<InboxAnswers, "ask">;
  readonly shown: readonly string[];
}>([
  {
    type: "decide",
    ask: {
      type: INBOX_ASK.DECIDE,
      status: INBOX_ASK_STATUS.ANSWERED,
      options: [{ label: "Cut it" }, { label: "Wait for rounding" }],
    },
    answers: { reply: INBOX_REPLY.CHOSE, choices: ["Cut it"] },
    shown: ["Cut it", "Wait for rounding"],
  },
  {
    type: "answer",
    ask: {
      type: INBOX_ASK.ANSWER,
      status: INBOX_ASK_STATUS.ANSWERED,
      fields: [
        { type: INBOX_FIELD.TEXT, label: "Version" },
        { type: INBOX_FIELD.TEXT, label: "Release notes" },
      ],
    },
    answers: { reply: INBOX_REPLY.SUBMITTED, values: [{ label: "Version", value: "0.25.0" }] },
    shown: ["Version", "Release notes"],
  },
  {
    type: "do",
    ask: {
      type: INBOX_ASK.DO,
      status: INBOX_ASK_STATUS.ANSWERED,
      steps: ["Tag the commit", "Publish the notes"],
    },
    answers: { reply: INBOX_REPLY.NOT_DONE, steps: [0] },
    shown: ["1/2 done"],
  },
])(
  "an answered $type ask draws whole in a thread whose Inbox item is listed without its messages",
  async ({ ask, answers, shown }) => {
    const askId = "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const settledAt = 1_800_000_000_009;

    const asking = kept(askId, "", 3, {
      itemId: ASKED_ITEM_ID,
      agentId: null,
      chatId: null,
      text: "Cut the release tonight?",
      ask,
      item: {
        id: ASKED_ITEM_ID,
        key: "a1b2c3d4",
        title: "Cut the release tonight?",
        revision: 2,
        status: INBOX_STATUS.ANSWERED,
        closedReason: null,
        closedBy: null,
        settledAt,
        updatedAt: settledAt,
      },
    });

    const reply = kept("5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31", "e5f6a7b8", 4, {
      itemId: ASKED_ITEM_ID,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      userId: "user-dana",
      name: "Dana",
      threadRoot: "a1b2c3d4",
      topLevel: false,
      answers: { ask: askId, ...answers },
      createdAt: settledAt,
    });

    const listed = inboxItemOfRow(
      inboxRowOf({
        id: ASKED_ITEM_ID,
        agentId: MANAGER,
        key: "a1b2c3d4",
        revision: 2,
        version: INBOX_WIRE_VERSION,
        title: "Cut the release tonight?",
        needsReply: true,
        status: INBOX_STATUS.ANSWERED,
        postedAt: 1_800_000_000_003,
        updatedAt: settledAt,
        thread: [],
      }),
    );

    await threadWithAsks([asking, reply], [], [listed]);
    const answered = document.querySelector('[data-message-id="e5f6a7b8"] [data-inbox-answered]');

    for (const words of shown) expect(answered?.textContent).toContain(words);
  },
);

test.each([
  {
    settled: "answered",
    status: INBOX_ASK_STATUS.ANSWERED,
    repliesAfter: 0,
  },
  {
    settled: "withdrawn, too long ago for the listed item to hold it,",
    status: INBOX_ASK_STATUS.WITHDRAWN,
    repliesAfter: 7,
  },
])(
  "an ask $settled draws settled with every option while the thread's older read holds it open",
  async ({ status, repliesAfter }) => {
    const askId = "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    const replyId = "5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31";
    const waitsOn = { userId: "user-dana", name: "Dana" };
    const options = [{ label: "Cut it" }, { label: "Wait for rounding" }];
    const answers = { ask: askId, reply: INBOX_REPLY.CHOSE, choices: ["Cut it"] };
    const answered = status === INBOX_ASK_STATUS.ANSWERED;

    const asking = kept(askId, "", 3, {
      itemId: ASKED_ITEM_ID,
      agentId: null,
      chatId: null,
      text: "Cut the release tonight?",
      ask: { type: INBOX_ASK.DECIDE, status: INBOX_ASK_STATUS.OPEN, options },
      item: {
        id: ASKED_ITEM_ID,
        key: "a1b2c3d4",
        title: "Cut the release tonight?",
        revision: 2,
        status: INBOX_STATUS.OPEN,
        waitsOn,
        closedReason: null,
        closedBy: null,
        settledAt: null,
        updatedAt: 1_800_000_000_003,
      },
    });

    const reply = kept(replyId, "e5f6a7b8", 4, {
      itemId: ASKED_ITEM_ID,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      userId: "user-dana",
      name: "Dana",
      threadRoot: "a1b2c3d4",
      topLevel: false,
      answers,
    });

    const thread: readonly InboxMessage[] = [
      {
        id: askId,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Cut the release tonight?",
        ask: {
          type: INBOX_ASK.DECIDE,
          options,
          status,
          ...(answered ? undefined : { withdrawnReason: "The release went out" }),
        },
        createdAt: 1_800_000_000_003,
      },
      ...(answered
        ? [
            {
              id: replyId,
              author: INBOX_MESSAGE_AUTHOR.MEMBER,
              member: waitsOn,
              text: "",
              answers,
              createdAt: 1_800_000_000_004,
            },
          ]
        : []),
      ...Array.from({ length: repliesAfter }, (_, at) => ({
        id: `5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f4${at}`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: `Note ${at}`,
        createdAt: 1_800_000_000_010 + at,
      })),
    ];

    const listed = inboxItemOfRow(
      inboxRowOf({
        id: ASKED_ITEM_ID,
        agentId: MANAGER,
        key: "a1b2c3d4",
        revision: 3,
        version: INBOX_WIRE_VERSION,
        title: "Cut the release tonight?",
        needsReply: true,
        status: INBOX_STATUS.OPEN,
        waitsOn,
        postedAt: 1_800_000_000_003,
        updatedAt: 1_800_000_000_020,
        thread,
      }),
    );

    await testQueryClientNow().prefetchQuery(SIDE_BUNDLES.descriptionEditor);

    const text = await threadWithAsks(answered ? [asking, reply] : [asking], [], [listed], thread);

    expect(text.split("Wait for rounding")).toHaveLength(2);
    expect(document.querySelector("[data-inbox-draft-ask]")).toBeNull();
  },
);

test("Edit on a reader's resolve without an answer opens the ask's options, and saves a pick as the answer", async () => {
  const askId = "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const settledAt = 1_800_000_000_009;

  const asking = askedRow(
    askId,
    3,
    "Cut the release tonight?",
    "Cut it",
    {
      id: ASKED_ITEM_ID,
      key: "a1b2c3d4",
      title: "Cut the release tonight?",
      revision: 2,
      status: INBOX_STATUS.CLOSED,
      closedReason: null,
      closedBy: { userId: "user-dana", name: "Dana" },
      settledAt,
      updatedAt: settledAt,
    },
    INBOX_ASK_STATUS.WITHDRAWN,
  );

  const note = kept("5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31", "e5f6a7b8", 4, {
    itemId: ASKED_ITEM_ID,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    threadRoot: "a1b2c3d4",
    topLevel: false,
    createdAt: settledAt,
  });

  await testQueryClientNow().prefetchQuery(SIDE_BUNDLES.descriptionEditor);
  const text = await threadWithAsks([asking, note]);
  expect(text).toContain(INBOX_EVENT_WORDS.RESOLVED);

  const press = async (label: string) => {
    const button = [...document.querySelectorAll<HTMLElement>("button, [role=radio]")].find(
      (each) => [each.textContent?.trim(), each.getAttribute("aria-label")].includes(label),
    );

    expect(button, label).toBeDefined();
    await act(async () => button?.click());
    await settle();
  };

  const sent: unknown[] = [];
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_CHAT_EDIT]: (request) => {
      sent.push(request);

      return Promise.resolve({ changed: true });
    },
  });
  const row = document.querySelector('[data-message-id="e5f6a7b8"]');
  expect(row).not.toBeNull();
  await act(async () => row?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true })));
  await settle();
  await press(REWIND_WORDS.EDIT);
  await press("Cut it");
  await press(CHAT_EDIT_WORDS.SAVE);

  expect(sent).toMatchObject([
    {
      messageId: "e5f6a7b8",
      text: "",
      answers: { ask: askId, reply: INBOX_REPLY.CHOSE, choices: ["Cut it"] },
    },
  ]);
});

test("an ask drawn from the device's rows stands at its newest standing, its options inline for the reader and held for a teammate's, with whom it waits on", async () => {
  const standing = {
    id: ASKED_ITEM_ID,
    key: "a1b2c3d4",
    title: "Cut the release tonight?",
    status: INBOX_STATUS.OPEN,
    closedReason: null,
    closedBy: null,
    settledAt: null,
  };

  const rows = (waitsOn: { readonly userId: string; readonly name: string }) => [
    askedRow("7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d", 3, "Cut the release tonight?", "Cut it", {
      ...standing,
      waitsOn,
      revision: 2,
      updatedAt: 1_800_000_000_003,
    }),
    askedRow("9b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e", 4, "Or cut it tomorrow?", "Ship tomorrow", {
      ...standing,
      waitsOn,
      revision: 3,
      updatedAt: 1_800_000_000_004,
    }),
  ];

  await testQueryClientNow().prefetchQuery(SIDE_BUNDLES.descriptionEditor);
  const teammates = await threadWithAsks(rows({ userId: "user-sam", name: "Sam" }));

  assert.ok(teammates.includes("Ship tomorrow"), teammates);
  assert.ok(teammates.includes("Waiting on"), teammates);

  const readers = await threadWithAsks(rows({ userId: "user-dana", name: "Dana" }));

  assert.ok(readers.includes("Ship tomorrow"), readers);
  assert.ok(!readers.includes("Waiting on"), readers);
});

test("a reply in words to an ask only the device's rows hold settles the ask at once, rather than standing as Sending over its open options", async () => {
  const askId = "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

  const reply = kept("5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31", "", UNSEQUENCED, {
    itemId: ASKED_ITEM_ID,
    agentId: null,
    chatId: null,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    text: "What do you recommend?",
    answers: { ask: askId, reply: INBOX_REPLY.ANSWERED, choices: [] },
    createdAt: 1_800_000_000_010,
  });

  const asking = askedRow(askId, 3, "Cut the release tonight?", "Cut it", {
    id: ASKED_ITEM_ID,
    key: "a1b2c3d4",
    title: "Cut the release tonight?",
    revision: 2,
    status: INBOX_STATUS.OPEN,
    waitsOn: { userId: "user-dana", name: "Dana" },
    closedReason: null,
    closedBy: null,
    settledAt: null,
    updatedAt: 1_800_000_000_003,
  });

  await testQueryClientNow().prefetchQuery(SIDE_BUNDLES.descriptionEditor);
  const open = await threadWithAsks([asking]);
  expect(open).toContain("Cut it");

  const answered = await threadWithAsks([asking], [reply]);
  expect(answered).toContain("What do you recommend?");
  expect(answered).toContain("1 option, none picked");
  expect(answered).not.toContain("Cut it");
  expect(answered).not.toContain("Sending");
});

test("an answer to an ask the Inbox lists without its thread draws once from the moment it is sent until its row lands", async () => {
  const askId = "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const key = "5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31";
  const words = "What do you recommend?";
  const answers = { ask: askId, reply: INBOX_REPLY.ANSWERED, choices: [] };
  const createdAt = 1_800_000_000_010;

  const standing = {
    id: ASKED_ITEM_ID,
    key: "a1b2c3d4",
    title: "Cut the release tonight?",
    revision: 2,
    status: INBOX_STATUS.OPEN,
    waitsOn: { userId: "user-dana", name: "Dana" },
    closedReason: null,
    closedBy: null,
    settledAt: null,
    updatedAt: 1_800_000_000_003,
  };

  const asking = askedRow(askId, 3, "Cut the release tonight?", "Cut it", standing);
  const answered = { ...asking, item: { ...standing, status: INBOX_STATUS.ANSWERED } };

  const reply = kept(key, "", UNSEQUENCED, {
    itemId: ASKED_ITEM_ID,
    agentId: null,
    chatId: null,
    clientKey: key,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    text: words,
    answers,
    createdAt,
  });

  const listed = (status: InboxAskStatus, said: readonly InboxMessage[]): InboxItem =>
    inboxItemOfRow(
      inboxRowOf({
        id: ASKED_ITEM_ID,
        agentId: MANAGER,
        key: standing.key,
        revision: standing.revision,
        version: standing.revision,
        title: standing.title,
        needsReply: false,
        status: status === INBOX_ASK_STATUS.OPEN ? INBOX_STATUS.OPEN : INBOX_STATUS.ANSWERED,
        waitsOn: standing.waitsOn,
        postedAt: standing.updatedAt,
        updatedAt: standing.updatedAt,
        thread: [
          {
            id: askId,
            author: INBOX_MESSAGE_AUTHOR.AGENT,
            text: standing.title,
            ask: { type: INBOX_ASK.DECIDE, status, options: [{ label: "Cut it" }] },
            createdAt: asking.createdAt,
          },
          ...said,
        ],
      }),
    );

  const open = listed(INBOX_ASK_STATUS.OPEN, []);

  const settled = listed(INBOX_ASK_STATUS.ANSWERED, [
    {
      id: "0c4b7d92-6e1f-4a35-8b60-3f9d2a7c5e18",
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: { userId: "user-dana", name: "Dana" },
      text: words,
      answers,
      clientKey: key,
      createdAt,
    },
  ]);

  const landed = { ...reply, id: "0c4b7d92-6e1f-4a35-8b60-3f9d2a7c5e18", seq: 5 };

  await testQueryClientNow().prefetchQuery(SIDE_BUNDLES.descriptionEditor);

  const drawn = {
    sending: await threadWithAsks([asking], [reply], [open]),
    listedFirst: await threadWithAsks([asking], [reply], [settled]),
    leftOutbox: await threadWithAsks([asking], [], [settled]),
    landed: await threadWithAsks([answered, landed], [], [settled]),
  };

  for (const [at, text] of Object.entries(drawn)) {
    expect(text.split(words), at).toHaveLength(2);
    expect(text, at).not.toContain("Cut it");
    expect(text, at).not.toContain("Sending");
  }
});

test("a setup card's answer still sending draws no reply of its own in the thread, since its card says it is sending", async () => {
  const askId = "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

  const asking: Message = {
    ...askedRow(askId, 3, "Remove Grace?", "Remove", {
      id: ASKED_ITEM_ID,
      key: "a1b2c3d4",
      title: "Remove Grace?",
      revision: 2,
      status: INBOX_STATUS.OPEN,
      waitsOn: { userId: "user-dana", name: "Dana" },
      closedReason: null,
      closedBy: null,
      settledAt: null,
      updatedAt: 1_800_000_000_003,
    }),
    ask: {
      type: INBOX_ASK.SETUP,
      card: SETUP_CARD.CONFIRM,
      key: WORKSPACE_SETUP_KEY.MEMBER_REMOVE,
      title: "Grace Hopper",
      change: { from: "member", to: "removed" },
      subject: "user-grace",
      status: INBOX_ASK_STATUS.OPEN,
    },
  };

  const reply = kept("5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31", "", UNSEQUENCED, {
    itemId: ASKED_ITEM_ID,
    agentId: null,
    chatId: null,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    answers: { ask: askId, reply: INBOX_REPLY.APPROVED },
    createdAt: 1_800_000_000_010,
  });

  expect(await threadWithAsks([asking], [reply])).not.toContain("Sending");
});

test("a thread whose device read failed says so with a retry that asks the device to read it again", async () => {
  installScrollIntoView();
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };

  handState(
    {},
    {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [] } } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: { a1b2c3d4: { failed: true } } },
    },
  );
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  await act(async () =>
    rendered.render(
      withQueryClient(
        createElement(ManagerThreadTab, {
          chatBeside: false,
          agent: manager,
          control: agentsControl({ agents: [manager] }),
          shown: true,
          root: "a1b2c3d4",
        }),
      ),
    ),
  );
  await settle();

  const retry = [...container.querySelectorAll("button")].find((button) =>
    [button.textContent, button.getAttribute("aria-label")].includes(VERB.TRY_AGAIN),
  );

  assert.ok(retry !== undefined, container.innerHTML);

  const reread = vi.spyOn(fakeActPortCalls(), ACT_KIND.POOL_THREAD_RETRY);
  await act(async () => retry.click());
  await settle();

  assert.deepEqual(reread.mock.calls.at(-1)?.[0], { agentId: MANAGER, root: "a1b2c3d4" });
});

test("a replaced ask draws as its Manager's own settled line, as a withdrawn ask does, never as a summary line", async () => {
  const standing = {
    id: ASKED_ITEM_ID,
    key: "a1b2c3d4",
    title: "Cut the release tonight?",
    status: INBOX_STATUS.OPEN,
    waitsOn: { userId: "user-dana", name: "Dana" },
    closedReason: null,
    closedBy: null,
    settledAt: null,
  };

  await threadWithAsks([
    askedRow(
      "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      3,
      "Cut the release tonight?",
      "Cut it",
      { ...standing, revision: 3, updatedAt: 1_800_000_000_004 },
      INBOX_ASK_STATUS.REPLACED,
    ),
    askedRow("9b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e", 4, "Or cut it tomorrow?", "Ship tomorrow", {
      ...standing,
      revision: 3,
      updatedAt: 1_800_000_000_004,
    }),
  ]);

  const lines = [...document.querySelectorAll("[data-settled]")].map((line) =>
    (line.textContent ?? "").replace(/\s+/gu, " "),
  );

  assert.ok(
    lines.some((line) => line.includes(`Chief of Staff ${INBOX_EVENT_WORDS.REPLACED}`)),
    lines.join("\n"),
  );
});

test("a Manager's message it edited says (edited), whose press opens on the newest version's changed words and an arrow key steps to the original", async () => {
  installScrollIntoView();
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };

  handState(
    {},
    stagedChatReads({
      chats: {
        [MANAGER]: { rows: { messages: [{ ...SAID, text: "Edit test C", editedAt: 3_000 }] } },
      },
    }),
  );
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: manager,
          control: agentsControl({ agents: [manager] }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.AGENTS_CHAT_VERSIONS]: () =>
      Promise.resolve({ versions: [{ text: "Edit test B", writtenAt: 2_000 }] }),
  });

  const edited = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === CHAT_EDIT_WORDS.EDITED,
  );

  assert.ok(edited !== undefined, container.innerHTML);
  await act(async () => edited.click());
  await settle();

  const dialog = document.querySelector("[role=dialog]");

  const marked = () => ({
    struck: [...(dialog?.querySelectorAll("del") ?? [])].map((word) => word.textContent),
    added: [...(dialog?.querySelectorAll("ins") ?? [])].map((word) => word.textContent),
  });

  assert.deepEqual(marked(), { struck: ["B"], added: ["C"] }, document.body.innerHTML);
  assert.ok(dialog?.querySelector(".ui-edit-history-meta [data-actor-ref]") !== null);
  assert.ok(dialog?.textContent?.includes(CHAT_EDIT_WORDS.HISTORY_CURRENT));

  const fullButton = [...(dialog?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent === CHAT_EDIT_WORDS.HISTORY_FULL,
  );

  assert.ok(fullButton !== undefined);
  await act(async () => fullButton.click());
  await settle();
  assert.deepEqual(
    { ...marked(), words: dialog?.querySelector(".ui-edit-history-diff")?.textContent },
    { struck: [], added: [], words: "Edit test C" },
  );

  const diffButton = [...(dialog?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent === CHAT_EDIT_WORDS.HISTORY_DIFF,
  );

  assert.ok(diffButton !== undefined);
  await act(async () => diffButton.click());
  await settle();
  assert.deepEqual(marked(), { struck: ["B"], added: ["C"] });

  const newest = dialog?.querySelector<HTMLElement>(".ui-edit-history-version button");

  assert.ok(newest !== null && newest !== undefined);
  newest.focus();
  await act(async () =>
    newest.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
  );
  await settle();

  assert.deepEqual(
    { ...marked(), words: dialog?.querySelector(".ui-edit-history-diff")?.textContent },
    { struck: [], added: [], words: "Edit test B" },
  );
  assert.equal(
    [...(dialog?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent === CHAT_EDIT_WORDS.HISTORY_FULL,
    ),
    undefined,
  );
});

test("a connection's call a member answered stands while its turn works, a follow-up queued behind it included, and folds once the turn ends for good", async () => {
  installScrollIntoView();
  handState({}, stagedChatReads({ chats: { [MANAGER]: { rows: { messages: [SAID] } } } }));
  pushedTranscripts(() => []);

  const ask = {
    id: "6a1f0c47-2d0e-4a51-9f1e-0c1c7a3b9e10",
    toolUseId: "call-search",
    toolName: "mcp__gmail__search_threads",
    title: "Search your mail?",
    input: { query: "billing" },
    askedAt: 1_500,
    connection: "gmail",
  };

  const turnOf = (id: string, queuedAt: number, status: TurnStatus): AgentTurn => ({
    id,
    queuedAt,
    status,
  });

  const working = (
    turn: AgentTurn,
    pendingApprovals: readonly AgentPendingApproval[],
  ): AgentSummary => ({
    ...FAILED_BOOT,
    status: AGENT_STATUS.RUNNING,
    turnId: turn.id,
    turn,
    pendingApprovals,
  });

  const first = "0b7f3c2e-5d41-4c8a-9e2f-1a6b7c8d9e01";
  const followUp = "0b7f3c2e-5d41-4c8a-9e2f-1a6b7c8d9e02";
  const second = "0b7f3c2e-5d41-4c8a-9e2f-1a6b7c8d9e03";

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const draw = async (agent: AgentSummary) => {
    await act(async () =>
      root.render(
        withQueryClient(
          createElement(ManagerChatTab, {
            agent,
            control: agentsControl({ agents: [agent] }),
            shown: true,
          }),
        ),
      ),
    );
    await settle();
  };

  await draw(working(turnOf(first, 1_000, TURN_STATUS.RUNNING), [ask]));
  assert.ok((container.textContent ?? "").includes("search_threads"), container.textContent ?? "");

  await draw(working(turnOf(followUp, 2_000, TURN_STATUS.QUEUED), []));
  assert.ok((container.textContent ?? "").includes("search_threads"), container.textContent ?? "");

  await draw({
    ...FAILED_BOOT,
    status: AGENT_STATUS.COMPLETED,
    turn: turnOf(followUp, 2_000, TURN_STATUS.SETTLED),
    pendingApprovals: [],
  });
  assert.ok(!(container.textContent ?? "").includes("search_threads"), container.textContent ?? "");

  await draw(working(turnOf(second, 3_000, TURN_STATUS.RUNNING), []));
  assert.ok(!(container.textContent ?? "").includes("search_threads"), container.textContent ?? "");
});

test("a thread's box carries the reader's open ask in place of its message's inline options, keeping the reader's focus as the ask arrives, is replaced, and settles, and a pick in it waits for Enter to send", async () => {
  installScrollIntoView();
  installEditorLayout();

  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };

  const root = kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
    text: "Cut the release tonight?",
  });

  handState(
    {},
    {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [] } } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: { a1b2c3d4: { rows: [root] } } },
    },
  );
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const asked: InboxItem = {
    id: ASKED_ITEM_ID,
    agentId: MANAGER,
    key: "a1b2c3d4",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Cut the release tonight?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Cut the release tonight?",
        ask: {
          type: INBOX_ASK.DECIDE,
          status: INBOX_ASK_STATUS.OPEN,
          options: [{ label: "Cut it" }],
        },
        createdAt: 2_000,
      },
    ],
    postedAt: 2_000,
    updatedAt: 2_000,
  };

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);
  const sent: AgentInboxMessageParams[] = [];

  const control = agentsControl({
    agents: [manager],
    me: "user-dana",
    messageInbox: (params) => {
      sent.push(params);

      return new Promise(() => undefined);
    },
  });

  function WithAsks({
    byMessage,
    children,
  }: {
    byMessage: ReadonlyMap<string, InboxItem>;
    children?: ReactNode;
  }): ReactNode {
    useDraftsOwner(undefined);

    const inbox = useTaskInbox({
      taskId: undefined,
      agentId: MANAGER,
      shown: false,
      waiting: false,
      readerId: "user-dana",
      agents: control,
    });

    const asks: ManagerAsks = {
      byMessage,
      inbox,
      agents: control,
      readerId: "user-dana",
      workspaceId: "workspace-1",
      onResolve: () => undefined,
    };

    return createElement(ManagerAsksProvider, { value: asks }, children);
  }

  const draw = async (byMessage: ReadonlyMap<string, InboxItem>, inline = false) => {
    await act(async () =>
      rendered.render(
        withQueryClient(
          createElement(
            WithAsks,
            { byMessage },
            inline
              ? createElement(
                  AsksInThreadProvider,
                  { value: true },
                  createElement(ChatMessageAsk, { messageId: root.id }),
                )
              : null,
            createElement(ManagerThreadBox, {
              alone: false,
              agent: manager,
              control,
              shown: false,
              root: "a1b2c3d4",
              messages: [root.id],
              replyScope: createRef<HTMLElement>(),
              landed: new Set([`key-${root.id}`]),
              runBefore: undefined,
            }),
          ),
        ),
      ),
    );
    await settleWindow();
  };

  const field = () => container.querySelector<HTMLElement>("[contenteditable=true]");

  const focusedAfter = (was: HTMLElement) =>
    vi.waitFor(() => {
      const now = field();
      assert.ok(now !== null && now !== was, container.innerHTML);
      assert.ok(document.activeElement === now, String(document.activeElement?.outerHTML));

      return now;
    });

  await testQueryClientNow().prefetchQuery(SIDE_BUNDLES.descriptionEditor);
  await draw(new Map());
  const typing = field();
  assert.ok(typing !== null, container.innerHTML);
  await act(async () => typing.focus());
  assert.ok(document.activeElement === typing);

  await draw(new Map([[root.id, asked]]), true);
  assert.ok((container.textContent ?? "").includes("Cut it"), container.textContent ?? "");
  expect(container.querySelector("[data-chat-ask]")).toBeNull();
  const answering = await focusedAfter(typing);

  const replacing: InboxItem = { ...asked, id: "4d0f8b21-3c5e-4a7f-9b2d-6e8a0c1f3b5d" };
  await draw(new Map([[root.id, replacing]]), true);
  const replaced = await focusedAfter(answering);

  await draw(new Map());
  await focusedAfter(replaced);

  await draw(new Map([[root.id, asked]]), true);

  const cut = [...container.querySelectorAll<HTMLElement>('[role="radio"]')].find((each) =>
    (each.textContent ?? "").includes("Cut it"),
  );

  expect(cut).toBeDefined();
  await act(async () => cut?.click());
  await settleWindow();
  expect(sent).toHaveLength(0);

  pressInComposer(container, "Enter");
  await settleWindow();

  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ itemId: ASKED_ITEM_ID });
  expect(sent[0]?.answers?.choices).toEqual(["Cut it"]);
});

test("a thread's ask box and its reply box are one draft, so what was typed while the ask was open stays when it settles", async () => {
  installScrollIntoView();

  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };

  const root = kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
    text: "Cut the release tonight?",
  });

  handState(
    {},
    {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [] } } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: { a1b2c3d4: { rows: [root] } } },
    },
  );
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const askOf = (status: InboxItem["status"]): InboxItem => ({
    id: ASKED_ITEM_ID,
    agentId: MANAGER,
    key: "a1b2c3d4",
    chatThread: root.id,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Cut the release tonight?",
    needsReply: true,
    status,
    thread: [
      {
        id: "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Cut the release tonight?",
        ask: {
          type: INBOX_ASK.DECIDE,
          status: status === INBOX_STATUS.OPEN ? INBOX_ASK_STATUS.OPEN : INBOX_ASK_STATUS.ANSWERED,
          options: [{ label: "Cut it" }, { label: "Wait" }],
        },
        createdAt: 2_000,
      },
      {
        id: "8b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5f",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: "Ship it Friday",
        createdAt: 2_500,
      },
    ],
    postedAt: 2_000,
    updatedAt: 2_500,
  });

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);
  const control = agentsControl({ agents: [manager], me: "user-dana" });

  const writerHeld = createRef<ReturnType<typeof useDraftWriter>>();
  const inboxHeld = createRef<ReturnType<typeof useTaskInbox>>();

  function WithAsks({ byMessage }: { byMessage: ReadonlyMap<string, InboxItem> }): ReactNode {
    useDraftsOwner(undefined);
    writerHeld.current = useDraftWriter();

    const inbox = useTaskInbox({
      taskId: undefined,
      agentId: MANAGER,
      shown: false,
      waiting: false,
      readerId: "user-dana",
      agents: control,
    });

    inboxHeld.current = inbox;

    const asks: ManagerAsks = {
      byMessage,
      inbox,
      agents: control,
      readerId: "user-dana",
      workspaceId: "workspace-1",
      onResolve: () => undefined,
    };

    return createElement(
      ManagerAsksProvider,
      { value: asks },
      createElement(ManagerThreadBox, {
        alone: false,
        agent: manager,
        control,
        shown: false,
        root: "a1b2c3d4",
        messages: [root.id],
        replyScope: createRef<HTMLElement>(),
        landed: new Set([`key-${root.id}`]),
        runBefore: undefined,
      }),
    );
  }

  const draw = async (ask: InboxItem, first?: () => void) => {
    await act(async () => {
      first?.();
      rendered.render(
        withQueryClient(createElement(WithAsks, { byMessage: new Map([[root.id, ask]]) })),
      );
    });
    await settleWindow();
  };

  await testQueryClientNow().prefetchQuery(SIDE_BUNDLES.descriptionEditor);
  const open = askOf(INBOX_STATUS.OPEN);
  await draw(open);

  const shot = { name: "shot.png", mediaType: AGENT_ATTACHMENT_TYPE.PNG, data: "iVBORw0KGgo=" };
  const askPlace = inboxHeld.current?.placeOf(open);
  expect(askPlace).toBeDefined();

  await act(async () => {
    if (askPlace === undefined) return;
    writerHeld.current?.update(askPlace, (was) => ({
      ...was,
      text: "Ship it Friday",
      attachments: [shot],
    }));
  });
  await draw(askOf(INBOX_STATUS.ANSWERED));

  const replyDraft = writerHeld.current?.heldAt(
    (place) =>
      place.kind === DRAFT_PLACE.AGENT &&
      place.agentId === MANAGER &&
      "thread" in place &&
      place.thread === root.id,
  );

  expect(replyDraft?.attachments).toEqual([shot]);
  expect(replyDraft?.text).toContain("Ship it Friday");
});

test("thread button hides the draft label while that exact thread is open and shows it when closed or another thread is open", async () => {
  handState({}, {});

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  const threadWithReply = "root-with-reply";
  const threadWithoutReply = "root-without-reply";
  const otherThread = "root-other";

  const reply: ManagerChatLiveMessage = {
    ...SAID,
    id: "reply-1",
    seq: 3,
    clientKey: "key-reply-1",
    threadRoot: threadWithReply,
    text: "On it.",
    createdAt: 3_000,
  };

  let writer: ReturnType<typeof useDraftWriter> | undefined;

  function Harness({ openRoot }: { readonly openRoot: string | undefined }): ReactNode {
    useDraftsOwner(undefined);
    writer = useDraftWriter();

    return createElement(
      "div",
      null,
      createElement(
        "div",
        { "data-case": "with-reply" },
        createElement(ThreadSummary, {
          agentId: MANAGER,
          root: threadWithReply,
          replies: [{ message: reply, place: CHAT_RUN_ALONE }],
          face: undefined,
          open: openRoot === threadWithReply,
          onOpen: () => undefined,
        }),
      ),
      createElement(
        "div",
        { "data-case": "without-reply" },
        createElement(ThreadSummary, {
          agentId: MANAGER,
          root: threadWithoutReply,
          replies: [],
          face: undefined,
          open: openRoot === threadWithoutReply,
          onOpen: () => undefined,
        }),
      ),
      createElement(
        "div",
        { "data-case": "direct-zero-open" },
        createElement(ThreadReplies, {
          count: 0,
          faces: [],
          drafted: true,
          open: openRoot === threadWithoutReply,
          onOpen: () => undefined,
        }),
      ),
    );
  }

  const draw = async (openRoot: string | undefined) => {
    await act(async () => rendered.render(withQueryClient(createElement(Harness, { openRoot }))));
    await settle();
  };

  const textOf = (name: string) =>
    container.querySelector(`[data-case="${name}"]`)?.textContent ?? "";

  await draw(undefined);

  await act(async () => {
    writer?.update(
      { kind: DRAFT_PLACE.AGENT, taskId: null, agentId: MANAGER, thread: threadWithReply },
      (was) => ({ ...was, text: "Only what makes most sense" }),
    );
    writer?.update(
      { kind: DRAFT_PLACE.AGENT, taskId: null, agentId: MANAGER, thread: threadWithoutReply },
      (was) => ({ ...was, text: "Unsent first reply" }),
    );
  });

  try {
    expect(textOf("with-reply")).toContain("1 reply & 1 draft");
    expect(textOf("without-reply")).toContain("1 draft");
    expect(textOf("direct-zero-open")).toContain("1 draft");

    await draw(otherThread);
    expect(textOf("with-reply")).toContain("1 reply & 1 draft");
    expect(textOf("without-reply")).toContain("1 draft");
    expect(textOf("direct-zero-open")).toContain("1 draft");

    await draw(threadWithReply);
    expect(textOf("with-reply")).toContain("1 reply");
    expect(textOf("with-reply")).not.toContain("draft");
    expect(textOf("without-reply")).toContain("1 draft");

    await draw(threadWithoutReply);
    expect(textOf("with-reply")).toContain("1 reply & 1 draft");
    expect(textOf("without-reply")).toBe("");
    expect(textOf("direct-zero-open")).toContain("Reply in thread");
    expect(textOf("direct-zero-open")).not.toContain("draft");
  } finally {
    await act(async () => {
      writer?.drop((place) => place.kind === DRAFT_PLACE.AGENT && place.agentId === MANAGER);
    });
  }
});

test("a pending thread reply shows 1 reply on the parent message immediately, does not double-count once confirmed, and rolls back if refused", async () => {
  installScrollIntoView();
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
  const control = agentsControl({ agents: [manager], me: "user-dana" });
  const pendingKey = "pending-reply-1";
  const threadDoors = { open: SAID.id, onOpen: () => undefined };

  const reply: ManagerChatLiveMessage = {
    ...SAID,
    id: "00000003",
    seq: 3,
    clientKey: pendingKey,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: "user-dana",
    authorName: "Dana",
    text: "Sounds good.",
    threadRoot: SAID.id,
    createdAt: 4_000,
  };

  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  const renderWith = async (
    messages: readonly ManagerChatLiveMessage[],
    sending?: readonly {
      readonly clientKey: string;
      readonly text: string;
      readonly sentAt: number;
      readonly threadRoot: string;
      readonly sentBy: string;
      readonly refused?: { readonly failure: typeof AGENT_CALL_FAILURE.UNANSWERED };
    }[],
  ) => {
    const patch = stagedChatReads({
      chats: {
        [MANAGER]: { rows: { messages, ...(sending === undefined ? undefined : { sending }) } },
      },
    });

    handState({}, patch);
    writeExperiments({}, patch);
    await act(async () =>
      rendered.render(
        withQueryClient(
          createElement(
            ThreadDoorsProvider,
            { value: threadDoors },
            createElement(ManagerChatTab, { agent: manager, control, shown: true }),
          ),
        ),
      ),
    );
    await settle();
  };

  await renderWith(
    [SAID],
    [
      {
        clientKey: pendingKey,
        text: "Sounds good.",
        sentAt: 3_500,
        threadRoot: SAID.id,
        sentBy: "user-dana",
      },
    ],
  );
  expect(container.textContent).toContain("1 reply");

  await renderWith(
    [reply, SAID],
    [
      {
        clientKey: pendingKey,
        text: "Sounds good.",
        sentAt: 3_500,
        threadRoot: SAID.id,
        sentBy: "user-dana",
      },
    ],
  );
  expect(container.textContent).toContain("1 reply");
  expect(container.textContent).not.toContain("2 replies");

  await renderWith(
    [SAID],
    [
      {
        clientKey: pendingKey,
        text: "Sounds good.",
        sentAt: 3_500,
        threadRoot: SAID.id,
        sentBy: "user-dana",
        refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
      },
    ],
  );
  expect(container.textContent).not.toContain("1 reply");
});

test("under sync-messages, a pending thread reply shows 1 reply on both the parent message and the thread divider, stays 1 reply once confirmed, and rolls back if refused", async () => {
  installScrollIntoView();
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
  const control = agentsControl({ agents: [manager], me: "user-dana" });
  const threadDoors = { open: "a1b2c3d4", onOpen: () => undefined };

  const root = kept("0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", "a1b2c3d4", 1, {
    text: "Cut the release tonight?",
  });

  const pending = kept("5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31", "", UNSEQUENCED, {
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    text: "Yes, let's do it.",
    threadRoot: "a1b2c3d4",
    topLevel: false,
    createdAt: root.createdAt + 10_000,
  });

  const confirmed: Message = {
    ...pending,
    chatId: "e5f6a7b8",
    seq: 2,
  };

  const refused: Message = {
    ...pending,
    refused: { failure: AGENT_CALL_FAILURE.UNANSWERED },
  };

  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  const renderWith = async (threadRows: readonly Message[]) => {
    const patch = {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [root] } } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: { a1b2c3d4: { rows: threadRows } } },
    };

    handState({}, patch);
    writeExperiments({}, patch);
    await act(async () =>
      rendered.render(
        withQueryClient(
          createElement(
            ThreadDoorsProvider,
            { value: threadDoors },
            createElement(
              "div",
              null,
              createElement(ManagerChatTab, { agent: manager, control, shown: true }),
              createElement(ManagerThreadTab, {
                chatBeside: true,
                agent: manager,
                control,
                shown: true,
                root: "a1b2c3d4",
              }),
            ),
          ),
        ),
      ),
    );
    await settle();
  };

  await renderWith([pending, root]);
  expect(container.querySelector(".ui-thread-replies")?.textContent).toContain("1 reply");
  expect(container.querySelector(".ui-thread-rule")?.textContent).toContain("1 reply");

  await renderWith([confirmed, root]);
  expect(container.querySelector(".ui-thread-replies")?.textContent).toContain("1 reply");
  expect(container.querySelector(".ui-thread-replies")?.textContent).not.toContain("2 replies");
  expect(container.querySelector(".ui-thread-rule")?.textContent).toContain("1 reply");

  await renderWith([refused, root]);
  expect(container.querySelector(".ui-thread-replies")).toBeNull();
  expect(container.querySelector(".ui-thread-rule")).toBeNull();
});

test("a message still sending opens its thread, which takes a reply at once and stays open as the message lands, and closes only where the send is refused", async () => {
  installScrollIntoView();
  installEditorLayout();
  await testQueryClientNow().prefetchQuery(SIDE_BUNDLES.descriptionEditor);
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
  const control = agentsControl({ agents: [manager], me: "user-dana" });
  const key = "5d2e8a41-3c6b-4f0e-9a17-2b8c4d6e0f31";
  const opened = vi.fn<(thread: { readonly root: string }) => void>();
  const gone = vi.fn();
  const sent: AgentChatSendParams[] = [];

  const pending = kept(key, key, UNSEQUENCED, {
    clientKey: key,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    userId: "user-dana",
    name: "Dana",
    text: "Cut the release tonight?",
    createdAt: 1_800_000_000_000,
  });

  const landed: Message = { ...pending, id: "0b7c1f52-9e1a-4f43-a7f6-0d4c8e2a9b10", seq: 2 };
  const refused: Message = { ...pending, refused: { failure: AGENT_CALL_FAILURE.NOT_PERMITTED } };

  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  Object.assign(fakeActPortCalls(), {
    [ACT_KIND.AGENTS_CHAT_SEND]: (params: AgentChatSendParams) => {
      sent.push(params);

      return Promise.resolve({ agent: manager, messageId: "reply" });
    },
  });

  const chat = document.body.appendChild(document.createElement("div"));
  const thread = document.body.appendChild(document.createElement("div"));
  const chatRoot = createRoot(chat);
  const threadRoot = createRoot(thread);
  roots.push(chatRoot, threadRoot);

  const write = (row: Message, threads: DeviceThreads) => {
    const patch = {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [row] } } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: threads },
    };

    handState({}, patch);
    writeExperiments({}, patch);
  };

  write(pending, {});
  await act(async () =>
    chatRoot.render(
      withQueryClient(
        createElement(
          ThreadDoorsProvider,
          { value: { open: undefined, onOpen: opened } },
          createElement(ManagerChatTab, { agent: manager, control, shown: true }),
        ),
      ),
    ),
  );
  await settle();

  const reply = () =>
    chat.querySelector<HTMLButtonElement>(
      `[data-message-id="${key}"] button[aria-label="${CHAT_THREAD_WORDS.REPLY}"]`,
    );

  const hover = () =>
    act(async () => {
      chat
        .querySelector(`[data-message-id="${key}"] .ui-channel-message`)
        ?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    });

  await hover();
  await act(async () => reply()?.click());
  expect(opened).toHaveBeenCalledWith({ agentId: MANAGER, root: key });

  await act(async () =>
    threadRoot.render(
      withQueryClient(
        createElement(ManagerThreadTab, {
          chatBeside: true,
          agent: manager,
          control,
          shown: true,
          root: key,
          onGone: gone,
        }),
      ),
    ),
  );
  await settle();
  expect(thread.textContent).toContain(pending.text);

  await act(async () => write(pending, { [key]: { rows: [pending] } }));
  await settle();
  expect(thread.textContent).toContain(pending.text);

  typeInComposer(thread, "Yes, tonight.");
  pressInComposer(thread, "Enter");
  await settle();
  expect(sent).toEqual([expect.objectContaining({ text: "Yes, tonight.", threadRoot: key })]);

  for (const rows of [[pending], [landed]]) {
    await act(async () => write(landed, { [key]: { rows } }));
    await settle();
    expect(thread.textContent?.split(pending.text)).toHaveLength(2);
  }

  expect(gone).not.toHaveBeenCalled();

  await act(async () => write(refused, { [key]: { rows: [refused] } }));
  await settle();
  await hover();
  expect(gone).toHaveBeenCalled();
  expect(reply()).toBeNull();
  expect(chat.textContent).toContain(VERB.TRY_AGAIN);
});

test.each([{ beside: "alone" }, { beside: "a Thread" }] as const)(
  "a link to a message pages back in a Manager's chat brings it in, with $beside open, and never says it is gone while its last page is still landing",
  async ({ beside }) => {
    installScrollIntoView();
    const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
    const control = agentsControl({ agents: [manager], me: "user-dana" });
    const top = (seq: number) => kept(`m-${seq}`, `c-${seq}`, seq, { text: `Message ${seq}` });
    const sought = "c-10";
    const root = { ...LONG_THREAD_ROOT, seq: 90, topLevel: true };

    const reply = (seq: number) => kept(`reply-${seq}`, `r-${seq}`, seq, THREAD_REPLY);

    pushedTranscripts(() => [
      { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
    ]);

    let chat = [top(100), root];
    let replies = [reply(103)];

    const write = () => {
      const patch = {
        syncApplied: [SYNC_FAMILY.MESSAGES.switch],
        [LIVE_READ.POOL_ROWS]: {
          [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: chat } } },
        },
        [LIVE_READ.POOL_THREAD]: {
          [MANAGER]: {
            a1b2c3d4: { rows: [...replies, root] },
            [sought]: { rows: [top(10)] },
          },
        },
      };

      handState({}, patch);
      writeExperiments({}, patch);
    };

    const pages = [{ rows: [top(50)], more: true }];
    const last = { more: false };

    const older = vi.fn(async () => {
      const page = pages.shift();

      if (page === undefined) return last;
      chat = [...chat, ...page.rows];
      write();

      return { more: page.more };
    });

    Object.assign(fakeActPortCalls(), {
      [ACT_KIND.POOL_ROWS_OLDER]: older,
      [ACT_KIND.POOL_THREAD_OLDER]: async () => {
        replies = [reply(103), reply(102), reply(101)];
        write();

        return { more: false };
      },
    });
    write();

    const revealed: number[] = [];
    const container = document.body.appendChild(document.createElement("div"));
    const rendered = createRoot(container);
    roots.push(rendered);

    const tabs = [
      createElement(ManagerChatTab, { key: "chat", agent: manager, control, shown: true }),
      ...(beside === "a Thread"
        ? [
            createElement(ManagerThreadTab, {
              chatBeside: true,
              key: "thread",
              agent: manager,
              control,
              shown: true,
              root: "a1b2c3d4",
            }),
          ]
        : []),
    ];

    const draw = (asked: boolean) =>
      act(async () =>
        rendered.render(
          withQueryClient(
            createElement(
              MessageRevealProvider,
              {
                value: {
                  reveal: asked ? { agentId: MANAGER, messageId: sought, ask: 1 } : undefined,
                  onRevealed: (ask) => revealed.push(ask),
                },
              },
              createElement("div", null, tabs),
            ),
          ),
        ),
      );

    await draw(false);
    await settle();
    await draw(true);
    await vi.waitFor(() => expect(older).toHaveBeenCalledTimes(2));
    await settle();
    expect(revealed).toEqual([]);

    chat = [...chat, top(10)];
    await act(async () => write());
    await settle();
    await vi.waitFor(() => expect(revealed).toEqual([1]));
    expect(container.textContent).toContain("Message 10");
  },
);

test("a thread opened while the device's list of threads is still partly read draws its New line once the whole list says it is unread", async () => {
  installScrollIntoView();
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
  const control = agentsControl({ agents: [manager], me: "user-dana" });
  const reply = kept("reply-103", "r-103", 103, THREAD_REPLY);
  const root = { ...LONG_THREAD_ROOT, topLevel: true };

  const unread = {
    ...threadRow("root", []),
    agentId: MANAGER,
    rootId: "a1b2c3d4",
    root,
    replies: [reply],
  };

  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const write = (threads: { rows: (typeof unread)[]; kept?: true }) => {
    const patch = {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [root] } } },
        [POOL_KIND.MANAGER_THREAD]: { [POOL_INDEX.WHOLE]: { "user-dana": threads } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: { a1b2c3d4: { rows: [reply, root] } } },
    };

    handState({}, patch);
    writeExperiments({}, patch);
  };

  write({ rows: [], kept: true });
  Object.assign(fakeActPortCalls(), { [ACT_KIND.AGENTS_MARK_READ]: async () => ({}) });

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  await act(async () =>
    rendered.render(
      withQueryClient(
        createElement(ManagerThreadTab, {
          chatBeside: false,
          agent: manager,
          control,
          shown: true,
          root: "a1b2c3d4",
        }),
      ),
    ),
  );
  await settle();
  expect(container.querySelector(NEW_LINE)).toBeNull();

  await act(async () => write({ rows: [unread] }));
  await settle();
  expect(container.querySelector(NEW_LINE)).not.toBeNull();
});

test("a link to a Thread's reply that is deleted while the Thread is open says it is gone", async () => {
  installScrollIntoView();
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
  const control = agentsControl({ agents: [manager], me: "user-dana" });
  const root = { ...LONG_THREAD_ROOT, topLevel: true };
  const sought = "r-gone";
  const doors = { open: root.id, onOpen: () => undefined };
  const revealed: number[] = [];

  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const reply = kept("reply-103", "r-103", 103, THREAD_REPLY);

  const write = (found: readonly (typeof reply)[]) => {
    const patch = {
      syncApplied: [SYNC_FAMILY.MESSAGES.switch],
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [root] } } },
      },
      [LIVE_READ.POOL_THREAD]: {
        [MANAGER]: { [root.id]: { rows: [reply, root] }, [sought]: { rows: found } },
      },
    };

    handState({}, patch);
    writeExperiments({}, patch);
  };

  Object.assign(fakeActPortCalls(), {
    [ACT_KIND.POOL_ROWS_OLDER]: async () => ({ more: false }),
    [ACT_KIND.POOL_THREAD_OLDER]: async () => ({ more: false }),
  });
  write([kept("reply-gone", sought, 50, THREAD_REPLY)]);

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  await act(async () =>
    rendered.render(
      withQueryClient(
        createElement(
          MessageRevealProvider,
          {
            value: {
              reveal: { agentId: MANAGER, messageId: sought, ask: 1 },
              onRevealed: (ask) => revealed.push(ask),
            },
          },
          createElement(
            ThreadDoorsProvider,
            { value: doors },
            createElement(ManagerChatTab, { agent: manager, control, shown: true }),
            createElement(ManagerThreadTab, {
              chatBeside: true,
              agent: manager,
              control,
              shown: true,
              root: root.id,
            }),
          ),
        ),
      ),
    ),
  );
  await settle();
  expect(revealed).toEqual([]);

  await act(async () => write([]));
  await settle();
  await vi.waitFor(() => expect(revealed).toEqual([1]));
});

const READER = "f3a0c6d2-0b1e-4c2d-9a8b-7c6d5e4f3a21";

const FULL_PAGE = Array.from({ length: 50 }, (_, at) => ({
  ...SAID,
  id: `said-${String(50 - at)}`,
  clientKey: `said-key-${String(50 - at)}`,
  seq: 50 - at,
}));

async function chiefOlderReads(): Promise<readonly unknown[]> {
  installScrollIntoView();

  handState(
    {},
    stagedChatReads({
      chats: { [MANAGER]: { rows: { messages: FULL_PAGE }, kept: true } },
      readerThreads: { [READER]: { rows: { threads: [] } } },
    }),
  );
  pushedTranscripts(() => []);

  const chief: AgentSummary = {
    ...FAILED_BOOT,
    status: AGENT_STATUS.RUNNING,
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
    startedBy: { userId: READER, name: "Ada" },
  };

  const older = vi.fn<FakeActPort[typeof ACT_KIND.POOL_ROWS_OLDER]>(
    () => new Promise(() => undefined),
  );

  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.POOL_ROWS_OLDER]: older });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: chief,
          control: agentsControl({ agents: [chief], me: READER }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  return older.mock.calls.map(([ask]) => ask);
}

test("the member's own Chief of Staff they never wrote to reads its older pages by itself, so its welcome card never waits on a scroll to the top", async () => {
  expect(await chiefOlderReads()).toEqual([
    { kind: POOL_KIND.MESSAGE, index: POOL_INDEX.CHAT, value: MANAGER },
  ]);
});

test("a Chief of Staff's setup checklist stands over every message, so one landing never moves it, and marks Connect GitHub done only once a repository list has answered", async () => {
  installScrollIntoView();

  handState(
    {},
    stagedChatReads({
      chats: { [MANAGER]: { rows: { messages: [SAID] } } },
      readerThreads: { [READER]: { rows: { threads: [] } } },
    }),
  );
  pushedTranscripts(() => []);

  const chief: AgentSummary = {
    ...FAILED_BOOT,
    status: AGENT_STATUS.RUNNING,
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
    startedBy: { userId: READER, name: "Ada" },
  };

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.POOL_ROWS_OLDER]: () => Promise.resolve({ more: false }),
  });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: chief,
          control: agentsControl({
            agents: [chief],
            me: READER,
            models: [
              {
                id: chief.model,
                name: "Claude Opus 5.5",
                provider: MODEL_PROVIDER.ANTHROPIC,
                efforts: ["high"],
                credentialMissing: true,
              },
            ],
          }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  expect(document.body.textContent).toContain(CHIEF_START.SETUP_TITLE);
  expect(document.body.textContent).not.toContain(CHIEF_START.GITHUB);

  const words = document.body.textContent ?? "";
  expect(words).toContain(SAID.text);
  expect(words.indexOf(CHIEF_START.SETUP_TITLE)).toBeLessThan(words.indexOf(SAID.text));
});

test("ChatMessageAsk renders inline fields and Send for an answer ask with fields, a pick-several card's own Send naming its picks, and a pick-one card whose pick waits for its Send, while leaving a free-text answer ask without inline controls", async () => {
  handState({}, {});

  const manager: AgentSummary = {
    ...FAILED_BOOT,
    status: AGENT_STATUS.COMPLETED,
    startedBy: { userId: READER, name: "Ada" },
  };

  const fieldsMessageId = "a1b2c3d4";
  const freeTextMessageId = "e5f6a7b8";
  const fieldsAskId = "33333333-3333-4333-8333-333333333333";

  const fieldsItem: InboxItem = {
    id: "11111111-1111-4111-8111-111111111111",
    agentId: MANAGER,
    key: fieldsMessageId,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Invite flow details",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: fieldsAskId,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Three quick calls:",
        ask: {
          type: INBOX_ASK.ANSWER,
          fields: [
            {
              type: INBOX_FIELD.SELECT,
              label: "Scope",
              options: ["Admins", "Every member"],
              required: true,
            },
            {
              type: INBOX_FIELD.SELECT,
              label: "Expiry",
              options: ["24 hours", "7 days"],
              required: true,
            },
            {
              type: INBOX_FIELD.SELECT,
              label: "Delivery",
              options: ["Email only", "Email and link"],
              required: true,
            },
          ],
          status: INBOX_ASK_STATUS.OPEN,
        },
        createdAt: 2_000,
      },
    ],
    postedAt: 2_000,
    updatedAt: 2_000,
  };

  const freeTextItem: InboxItem = {
    id: "22222222-2222-4222-8222-222222222222",
    agentId: MANAGER,
    key: freeTextMessageId,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "When should this ship?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "When should this ship?",
        ask: {
          type: INBOX_ASK.ANSWER,
          status: INBOX_ASK_STATUS.OPEN,
        },
        createdAt: 3_000,
      },
    ],
    postedAt: 3_000,
    updatedAt: 3_000,
  };

  const pickMessageId = "c9d0e1f2";
  const pickAskId = "55555555-5555-4555-8555-555555555555";

  const pickItem: InboxItem = {
    ...freeTextItem,
    id: "66666666-6666-4666-8666-666666666666",
    key: pickMessageId,
    title: "Which platforms ship tonight?",
    thread: [
      {
        id: pickAskId,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Which platforms ship tonight?",
        ask: {
          type: INBOX_ASK.DECIDE,
          status: INBOX_ASK_STATUS.OPEN,
          multiple: true,
          options: [{ label: "macOS" }, { label: "iOS" }],
        },
        createdAt: 4_000,
      },
    ],
  };

  const oneMessageId = "d3e4f5a6";
  const oneAskId = "77777777-7777-4777-8777-777777777777";

  const oneItem: InboxItem = {
    ...freeTextItem,
    id: "88888888-8888-4888-8888-888888888888",
    key: oneMessageId,
    title: "Cut the release tonight?",
    thread: [
      {
        id: oneAskId,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Cut the release tonight?",
        ask: {
          type: INBOX_ASK.DECIDE,
          status: INBOX_ASK_STATUS.OPEN,
          options: [{ label: "Cut it" }, { label: "Wait" }],
        },
        createdAt: 5_000,
      },
    ],
  };

  const sent: AgentInboxMessageParams[] = [];

  const control = agentsControl({
    agents: [manager],
    me: READER,
    messageInbox: (params) => {
      sent.push(params);

      return new Promise(() => undefined);
    },
  });

  function Harness(): ReactNode {
    useDraftsOwner(undefined);

    const inbox = useTaskInbox({
      taskId: undefined,
      agentId: MANAGER,
      shown: true,
      waiting: false,
      readerId: READER,
      agents: control,
    });

    const asks: ManagerAsks = {
      byMessage: new Map([
        [fieldsMessageId, fieldsItem],
        [freeTextMessageId, freeTextItem],
        [pickMessageId, pickItem],
        [oneMessageId, oneItem],
      ]),
      inbox,
      agents: control,
      readerId: READER,
      workspaceId: "workspace-1",
      onResolve: () => undefined,
    };

    return createElement(
      ManagerAsksProvider,
      { value: asks },
      createElement(
        "div",
        { "data-case": "with-fields" },
        createElement(ChatMessageAsk, { messageId: fieldsMessageId }),
      ),
      createElement(
        "div",
        { "data-case": "free-text" },
        createElement(ChatMessageAsk, { messageId: freeTextMessageId }),
      ),
      createElement(
        "div",
        { "data-case": "pick-several" },
        createElement(ChatMessageAsk, { messageId: pickMessageId }),
      ),
      createElement(
        "div",
        { "data-case": "pick-one" },
        createElement(ChatMessageAsk, { messageId: oneMessageId }),
      ),
    );
  }

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () => root.render(withQueryClient(createElement(Harness))));
  await settle();

  const freeTextBox = container.querySelector<HTMLElement>('[data-case="free-text"]');
  expect(freeTextBox?.textContent).toBe("");

  const fieldsBox = container.querySelector<HTMLElement>('[data-case="with-fields"]');
  expect(fieldsBox?.textContent).toContain("Scope");
  expect(fieldsBox?.textContent).toContain("Expiry");
  expect(fieldsBox?.textContent).toContain("Delivery");

  const radioNamed = (label: string) =>
    [...(fieldsBox?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])].find((button) =>
      (button.textContent ?? "").includes(label),
    );

  const sendButton = () =>
    [...(fieldsBox?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(
      (button) => (button.textContent ?? "").trim() === "Send",
    );

  expect(sendButton()?.disabled).toBe(true);

  await act(async () => {
    radioNamed("Every member")?.click();
  });
  await act(async () => {
    radioNamed("7 days")?.click();
  });
  await act(async () => {
    radioNamed("Email and link")?.click();
  });

  expect(sendButton()?.disabled).toBe(false);

  await act(async () => {
    sendButton()?.click();
  });
  await settle();

  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    itemId: fieldsItem.id,
    answers: {
      ask: fieldsAskId,
      reply: INBOX_REPLY.SUBMITTED,
      values: [
        { label: "Scope", value: "Every member" },
        { label: "Expiry", value: "7 days" },
        { label: "Delivery", value: "Email and link" },
      ],
    },
  });

  const pickBox = container.querySelector<HTMLElement>('[data-case="pick-several"]');

  const pickSend = () =>
    [...(pickBox?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((button) =>
      (button.textContent ?? "").startsWith("Send"),
    );

  expect(pickSend()?.textContent).toBe("Send");
  expect(pickSend()?.disabled).toBe(true);

  const iOS = [...(pickBox?.querySelectorAll<HTMLElement>('[role="checkbox"]') ?? [])].find(
    (each) => (each.closest("label")?.textContent ?? each.textContent ?? "").includes("iOS"),
  );

  await act(async () => iOS?.click());
  expect(pickSend()?.textContent).toBe("Send 1 pick");
  expect(pickSend()?.disabled).toBe(false);

  await act(async () => pickSend()?.click());
  await settle();

  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({
    itemId: pickItem.id,
    answers: { ask: pickAskId, reply: INBOX_REPLY.CHOSE, choices: ["iOS"] },
  });

  const oneBox = container.querySelector<HTMLElement>('[data-case="pick-one"]');

  const oneSend = () =>
    [...(oneBox?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find((button) =>
      (button.textContent ?? "").startsWith("Send"),
    );

  const wait = [...(oneBox?.querySelectorAll<HTMLElement>("button[aria-pressed]") ?? [])].find(
    (each) => (each.textContent ?? "").includes("Wait"),
  );

  expect(wait).toBeDefined();
  expect(oneSend()?.disabled).toBe(true);
  await act(async () => wait?.click());
  await settle();
  expect(sent).toHaveLength(2);
  expect(oneSend()?.disabled).toBe(false);

  await act(async () => oneSend()?.click());
  await settle();

  expect(sent).toHaveLength(3);
  expect(sent[2]).toMatchObject({
    itemId: oneItem.id,
    answers: { ask: oneAskId, reply: INBOX_REPLY.CHOSE, choices: ["Wait"] },
  });
});

test.each([true, false])(
  "a thread's card draws its Manager's working line over the box only where it is read alone, until the turn settles (%s)",
  async (alone) => {
    installScrollIntoView();

    const manager: AgentSummary = {
      ...FAILED_BOOT,
      status: AGENT_STATUS.RUNNING,
      turnId: "turn-working",
      turn: { id: "turn-working", queuedAt: 1_000, status: TURN_STATUS.RUNNING },
    };

    handState({});
    pushedTranscripts(() => [
      { messages: [], cursor: "0:0", status: AGENT_STATUS.RUNNING, title: null },
    ]);

    const container = document.body.appendChild(document.createElement("div"));
    const rendered = createRoot(container);
    roots.push(rendered);

    const draw = async (agent: AgentSummary) => {
      await act(async () =>
        rendered.render(
          withQueryClient(
            createElement(ManagerThreadBox, {
              alone,
              agent,
              control: agentsControl({ agents: [agent] }),
              shown: false,
              root: "a1b2c3d4",
              messages: ["a1b2c3d4"],
              replyScope: createRef<HTMLElement>(),
              landed: new Set<string>(),
              runBefore: undefined,
            }),
          ),
        ),
      );
      await settle();
    };

    const lines = () => container.querySelectorAll("[data-manager-working]");

    await draw(manager);
    expect(lines()).toHaveLength(alone ? 1 : 0);
    expect(container.querySelector("[data-working] .ph-mask")?.textContent).toBe(
      alone ? `${agentName(manager)} is working…` : undefined,
    );

    await draw({
      ...manager,
      status: AGENT_STATUS.COMPLETED,
      turn: { id: "turn-working", queuedAt: 1_000, status: TURN_STATUS.SETTLED },
    });
    expect(lines()).toHaveLength(0);
  },
);

test("a thread's card read alone says its Manager is starting in place of the working line, as the chat does", async () => {
  installScrollIntoView();

  const starting: AgentSummary = {
    ...FAILED_BOOT,
    status: AGENT_STATUS.STARTING,
    machine: AGENT_MACHINE.DEVICE,
    mac: { name: "Studio" },
    turnId: "turn-starting",
    turn: { id: "turn-starting", queuedAt: 1_000, status: TURN_STATUS.QUEUED },
  };

  handState({});
  pushedTranscripts(() => [
    {
      messages: [],
      cursor: "0:0",
      status: AGENT_STATUS.STARTING,
      title: null,
      boot: { phase: BOOT_PHASE.STARTING, since: 2_000 },
    },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  await act(async () =>
    rendered.render(
      withQueryClient(
        createElement(ManagerThreadBox, {
          alone: true,
          agent: starting,
          control: agentsControl({ agents: [starting] }),
          shown: true,
          root: "a1b2c3d4",
          messages: ["a1b2c3d4"],
          replyScope: createRef<HTMLElement>(),
          landed: new Set<string>(),
          runBefore: undefined,
        }),
      ),
    ),
  );
  await settle();

  expect(container.querySelector("[data-manager-working]")).toBeNull();
  expect(container.querySelector("[data-working] .ph-mask")?.textContent).toBe(
    bootStartingWords(AGENT_MACHINE.DEVICE, "Studio", undefined),
  );
});

test("a thought cut short under a Manager's working line reads whole once opened", async () => {
  installScrollIntoView();
  handState({});
  const turnId = "5c2e9a71-3b64-4f0d-8a1e-6d7f8091a2b3";

  const readPart = vi.fn(async () => ({
    part: { type: "reasoning", text: "Every check on the release passed." },
  }));

  Object.assign(fakeActPortCalls(), { [ACT_KIND.AGENTS_PART]: readPart });
  pushedTranscripts(() => [
    {
      messages: [
        {
          id: turnId,
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [{ type: "reasoning", text: "" }],
          cutParts: [{ index: 0, field: "text", bytes: 90_000, head: "Every", tail: "passed." }],
          startedAt: 1_000,
        },
      ],
      cursor: "0:0",
      status: AGENT_STATUS.RUNNING,
      title: null,
    },
  ]);

  const manager: AgentSummary = {
    ...FAILED_BOOT,
    status: AGENT_STATUS.RUNNING,
    turnId,
    turn: { id: turnId, queuedAt: 1_000, status: TURN_STATUS.RUNNING },
  };

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  await act(async () =>
    rendered.render(
      withQueryClient(
        createElement(ManagerThreadBox, {
          alone: true,
          agent: manager,
          control: agentsControl({ agents: [manager] }),
          shown: true,
          root: "a1b2c3d4",
          messages: ["a1b2c3d4"],
          replyScope: createRef<HTMLElement>(),
          landed: new Set<string>(),
          runBefore: undefined,
        }),
      ),
    ),
  );
  await settle();

  const triggers = () =>
    container.querySelectorAll<HTMLElement>(`[data-manager-working] :is(${TRACE_TRIGGER})`);

  await act(async () => triggers()[0]?.click());
  await settle();
  await act(async () => triggers()[1]?.click());
  await settle();

  expect(readPart).toHaveBeenCalled();
  expect(container.textContent).toContain("Every check on the release passed.");
});

test("a Manager held at a usage limit mid-turn keeps the work it did open to its reader, and draws no working line", async () => {
  installScrollIntoView();
  handState({}, stagedChatReads({ chats: { [MANAGER]: { rows: { messages: [] } } } }));
  const turnId = "0b7f3c2e-5d41-4c8a-9e2f-1a6b7c8d9e04";

  pushedTranscripts(() => [
    {
      messages: [
        {
          id: turnId,
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            { type: "text", text: "Reading the merged pull requests." },
            {
              type: "data-usage-limit",
              data: { agent: "Claude", resetsAt: Date.now() + 60 * 60_000 },
            },
          ],
          startedAt: 1_000,
        },
      ],
      cursor: "0:0",
      status: AGENT_STATUS.RUNNING,
      title: null,
    },
  ]);

  const held: AgentSummary = {
    ...FAILED_BOOT,
    status: AGENT_STATUS.RUNNING,
    turnId,
    turn: {
      id: turnId,
      queuedAt: 1_000,
      status: TURN_STATUS.RUNNING,
      waitsUntil: Date.now() + 60 * 60_000,
    },
  };

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(ManagerChatTab, {
          agent: held,
          control: agentsControl({ agents: [held] }),
          shown: true,
        }),
      ),
    ),
  );
  await settle();

  const show = [...container.querySelectorAll<HTMLElement>(TRACE_TRIGGER)].find(
    (summary) => summary.textContent === "Show work",
  );

  assert.ok(show !== undefined, container.textContent ?? "");
  assert.ok(!(container.textContent ?? "").includes("is working"));

  await act(async () => show.click());
  await settle();

  const text = container.textContent ?? "";
  assert.ok(text.includes("Reading the merged pull requests."), text);
  assert.ok(!text.includes("hit its limit"), text);
});

function resolveFlag(): (on: boolean) => void {
  const flags = fixtureFlagClient();
  onTestFinished(installFlagClient(flags));

  return (on) =>
    act(() => flags.updateEarlyAccessFeatureEnrollment(FEATURE_FLAG.RESOLVE_MANAGER_THREADS, on));
}

test("resolving a thread folds it to one line, neighbors fold together across days, resolving again folds an open group, and a newer reply reopens it, only with the flag on", async () => {
  installScrollIntoView();
  const flag = resolveFlag();
  window.localStorage.clear();
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
  const control = agentsControl({ agents: [manager], me: "user-dana" });
  const doors = { open: undefined, onOpen: vi.fn() };
  const marked = vi.fn(() => Promise.resolve({}));
  Object.assign(fakeActPortCalls(), { [ACT_KIND.AGENTS_MARK_READ]: marked });
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const day = 24 * 60 * 60 * 1_000;

  const asked = (id: string, seq: number, text: string, lastAt: number) => ({
    ...SAID,
    id,
    seq,
    clientKey: `key-${id}`,
    text,
    createdAt: seq * day,
    thread: { count: 2, lastAt, repliers: [], asked: [] },
  });

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  const renderWith = async (
    messages: readonly ManagerChatLiveMessage[],
    threads: Readonly<Record<string, { rows: readonly Message[] }>> = {},
    listed: readonly ReturnType<typeof threadRow>[] = [],
  ) => {
    const staged = stagedChatReads({ chats: { [MANAGER]: { rows: { messages } } } });

    const patch = {
      ...staged,
      [LIVE_READ.POOL_ROWS]: {
        ...staged[LIVE_READ.POOL_ROWS],
        [POOL_KIND.MANAGER_THREAD]: { [POOL_INDEX.WHOLE]: { "user-dana": { rows: listed } } },
      },
      [LIVE_READ.POOL_THREAD]: { [MANAGER]: threads },
    };

    handState({}, patch);
    writeExperiments({}, patch);
    await act(async () =>
      rendered.render(
        withQueryClient(
          createElement(
            ThreadDoorsProvider,
            { value: doors },
            createElement(
              WithAsks,
              { control },
              createElement(ManagerChatTab, { agent: manager, control, shown: true }),
            ),
          ),
        ),
      ),
    );
    await settle();
  };

  const buttons = (name: string) =>
    [...container.querySelectorAll("button")].filter(
      (button) => button.textContent === name || button.getAttribute("aria-label") === name,
    );

  const checks = () =>
    container.querySelectorAll(".ui-resolved-thread[data-message-id] svg").length;

  const drawn = (check: () => void) =>
    vi.waitFor(async () => {
      await settle();
      check();
    });

  const press = async (button: HTMLButtonElement | undefined) => {
    assert.ok(button !== undefined, container.innerHTML);
    await act(async () => button.click());
    await settle();
  };

  const later = asked("00000004", 4, "Second thread.", 4 * day + 1);

  const plain = {
    ...SAID,
    id: "00000005",
    seq: 5,
    clientKey: "key-5",
    text: "No replies.",
    createdAt: 4 * day + 3,
  };

  await renderWith([plain, later, asked("00000003", 3, "First thread.", 3 * day + 1)]);

  await drawn(() => assert.ok(container.textContent?.includes("Second thread.")));
  assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE).length, 0);

  flag(true);
  await drawn(() => assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE).length, 2));
  await press(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE)[0]);

  expect(marked).toHaveBeenLastCalledWith(
    { agentId: MANAGER, thread: "00000003", readMark: READ_MARK.READ },
    undefined,
  );
  await drawn(() => assert.equal(container.querySelectorAll(".ui-resolved-thread").length, 1));
  assert.ok(container.textContent?.includes("First thread."));
  assert.equal(checks(), 1);

  await press(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE)[0]);
  await drawn(() => assert.equal(buttons(resolvedThreadsWords(2)).length, 1));
  assert.ok(!container.textContent?.includes("First thread."), container.textContent ?? "");

  flag(false);
  await drawn(() => assert.ok(container.textContent?.includes("First thread.")));
  assert.equal(container.querySelectorAll(".ui-resolved-thread").length, 0);
  assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE).length, 0);

  flag(true);
  await drawn(() => assert.equal(buttons(resolvedThreadsWords(2)).length, 1));
  await press(buttons(resolvedThreadsWords(2))[0]);
  assert.ok(container.textContent?.includes("First thread."));
  await drawn(() => assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.REOPEN_SHORT).length, 2));
  assert.equal(checks(), 0);

  await press(buttons(CHAT_THREAD_RESOLVE_WORDS.REOPEN_SHORT)[1]);
  await drawn(() => assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE).length, 1));
  await press(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE)[0]);
  await drawn(() => assert.equal(buttons(resolvedThreadsWords(2)).length, 1));
  assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.REOPEN_SHORT).length, 0);
  await press(buttons(resolvedThreadsWords(2))[0]);
  await drawn(() => assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.REOPEN_SHORT).length, 2));

  const first = asked("00000003", 3, "First thread.", 3 * day + 1);

  await renderWith([plain, later, first], {}, [
    { ...threadRow("root", []), agentId: MANAGER, rootId: "00000003", lastActivityAt: 5 * day },
  ]);
  await drawn(() => assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE).length, 1));
  assert.equal(container.querySelectorAll(".ui-resolved-thread").length, 1);

  await press(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE)[0]);
  await drawn(() => assert.equal(buttons(resolvedThreadsWords(2)).length, 1));

  const answered = { ...later, thread: { ...later.thread, count: 3, lastAt: 4 * day + 2 } };
  await renderWith([plain, answered, first]);
  await drawn(() => assert.equal(container.querySelectorAll(".ui-resolved-thread").length, 1));
  await drawn(() => assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE).length, 1));

  await press(buttons(CHAT_THREAD_RESOLVE_WORDS.REOPEN_SHORT)[0]);
  await drawn(() => assert.equal(container.querySelectorAll(".ui-resolved-thread").length, 0));

  await drawn(() => assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE).length, 2));

  const asking = askedRow("7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d", 6, "Cut it?", "Cut it", {
    id: ASKED_ITEM_ID,
    key: "00000004",
    title: "Cut it?",
    revision: 1,
    status: INBOX_STATUS.OPEN,
    waitsOn: { userId: "user-dana", name: "Dana" },
    closedReason: null,
    closedBy: null,
    settledAt: null,
    updatedAt: 2_000,
  });

  await renderWith([plain, answered, first], {
    "00000004": { rows: [asking, kept("later-row", "00000004", 4, {})] },
  });
  await drawn(() => assert.equal(buttons(CHAT_THREAD_RESOLVE_WORDS.RESOLVE).length, 1));
  assert.equal(container.querySelectorAll(".ui-resolved-thread").length, 0);
});

test("a thread's head offers Resolve over an unread mention, and not while an ask waits on the reader, only with the flag on", async () => {
  const flag = resolveFlag();
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
  const control = agentsControl({ agents: [manager], me: "user-dana" });
  const askedId = "5e6f7a8b";

  const root = kept("root-row", "a1b2c3d4", 1, {
    thread: { count: 2, lastAt: 1_800_000_000_002, repliers: [], asked: [askedId] },
  });

  const reply = kept("reply-row", "b2c3d4e5", 2, { threadRoot: "a1b2c3d4", topLevel: false });

  const mentioned = {
    ...threadRow("root", []),
    rootId: "a1b2c3d4",
    root,
    replies: [reply],
    agentId: MANAGER,
    unread: true,
    mentionsUnread: true,
  };

  const holding = (thread: readonly Message[]) => ({
    syncApplied: [SYNC_FAMILY.MESSAGES.switch],
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [root] } } },
      [POOL_KIND.MANAGER_THREAD]: {
        [POOL_INDEX.WHOLE]: { "user-dana": { rows: [mentioned] } },
      },
    },
    [LIVE_READ.POOL_THREAD]: { [MANAGER]: { a1b2c3d4: { rows: thread } } },
  });

  handState({}, holding([reply, root]));

  const waiting: InboxItem = {
    id: ASKED_ITEM_ID,
    agentId: MANAGER,
    key: askedId,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Cut the release tonight?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Cut the release tonight?",
        ask: {
          type: INBOX_ASK.DECIDE,
          status: INBOX_ASK_STATUS.OPEN,
          options: [{ label: "Cut it" }],
        },
        createdAt: 2_000,
      },
    ],
    postedAt: 2_000,
    updatedAt: 2_000,
  };

  function Head({ byMessage }: { byMessage: ReadonlyMap<string, InboxItem> }): ReactNode {
    useDraftsOwner(undefined);

    const inbox = useTaskInbox({
      taskId: undefined,
      agentId: MANAGER,
      shown: false,
      waiting: false,
      readerId: "user-dana",
      agents: control,
    });

    const asks: ManagerAsks = {
      byMessage,
      inbox,
      agents: control,
      readerId: "user-dana",
      workspaceId: "workspace-1",
      onResolve: () => undefined,
    };

    return createElement(
      ManagerAsksProvider,
      { value: asks },
      createElement(ThreadResolveButton, {
        agentId: MANAGER,
        root: "a1b2c3d4",
        onResolved: () => undefined,
      }),
    );
  }

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  const draw = async (byMessage: ReadonlyMap<string, InboxItem>) => {
    await act(async () => rendered.render(withQueryClient(createElement(Head, { byMessage }))));
    await settle();
  };

  const offered = () =>
    container.querySelector(`[aria-label="${CHAT_THREAD_RESOLVE_WORDS.RESOLVE}"]`) !== null;

  await draw(new Map());
  assert.equal(offered(), false);

  flag(true);
  assert.equal(offered(), true);

  await draw(new Map([[askedId, waiting]]));
  assert.equal(offered(), false);

  await draw(new Map());
  assert.equal(offered(), true);

  const asking = askedRow("7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d", 3, waiting.title, "Cut it", {
    id: ASKED_ITEM_ID,
    key: askedId,
    title: waiting.title,
    revision: 1,
    status: INBOX_STATUS.OPEN,
    waitsOn: { userId: "user-dana", name: "Dana" },
    closedReason: null,
    closedBy: null,
    settledAt: null,
    updatedAt: 2_000,
  });

  await act(async () => writeExperiments({}, holding([asking, reply, root])));
  await settle();
  assert.equal(offered(), false);
});

test("a link to a reply in a folded thread unfolds the threads folded with it", async () => {
  installScrollIntoView();
  resolveFlag()(true);
  const manager: AgentSummary = { ...FAILED_BOOT, status: AGENT_STATUS.COMPLETED };
  const control = agentsControl({ agents: [manager], me: "user-dana" });
  const onOpen = vi.fn();
  const sought = "r-sought";

  const rootOf = (id: string, seq: number) =>
    kept(`row-${id}`, id, seq, {
      text: `Thread ${id}`,
      thread: { count: 1, lastAt: 1_800_000_000_050, repliers: [], asked: [] },
    });

  const one = rootOf("a1b2c3d4", 1);
  const two = rootOf("b2c3d4e5", 2);

  window.localStorage.setItem(
    "app.resolvedThreads",
    JSON.stringify({
      [`${MANAGER}/a1b2c3d4`]: 1_800_000_000_050,
      [`${MANAGER}/b2c3d4e5`]: 1_800_000_000_050,
    }),
  );

  const reply = kept("reply-row", sought, 50, { threadRoot: "a1b2c3d4", topLevel: false });

  const patch = {
    syncApplied: [SYNC_FAMILY.MESSAGES.switch],
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MESSAGE]: { [POOL_INDEX.CHAT]: { [MANAGER]: { rows: [two, one] } } },
    },
    [LIVE_READ.POOL_THREAD]: { [MANAGER]: { [sought]: { rows: [reply, one] } } },
  };

  handState({}, patch);
  writeExperiments({}, patch);
  pushedTranscripts(() => [
    { messages: [], cursor: "0:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const container = document.body.appendChild(document.createElement("div"));
  const rendered = createRoot(container);
  roots.push(rendered);

  const draw = (reveal: { agentId: string; messageId: string; ask: number } | undefined) =>
    act(async () =>
      rendered.render(
        withQueryClient(
          createElement(
            MessageRevealProvider,
            { value: { reveal, onRevealed: () => undefined } },
            createElement(
              ThreadDoorsProvider,
              { value: { open: undefined, onOpen } },
              createElement(ManagerChatTab, { agent: manager, control, shown: true }),
            ),
          ),
        ),
      ),
    );

  const lines = () => container.querySelectorAll(".ui-resolved-thread[data-message-id]").length;

  await draw(undefined);
  await vi.waitFor(async () => {
    await settle();
    expect(container.textContent).toContain(resolvedThreadsWords(2));
  });
  expect(lines()).toBe(0);

  await draw({ agentId: MANAGER, messageId: sought, ask: 1 });
  await vi.waitFor(async () => {
    await settle();
    expect(lines()).toBe(2);
  });
  expect(onOpen).toHaveBeenCalledWith({ agentId: MANAGER, root: "a1b2c3d4" });
  window.localStorage.clear();
});
