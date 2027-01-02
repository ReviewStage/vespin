// @vitest-environment jsdom

import assert from "node:assert/strict";
import { MOTION_DELAY_MS } from "@repo/brand";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_STATUS,
  FROM_MESSAGE_HOW,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import {
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OPTION_MEDIA,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_TAKE_BACK,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
} from "@repo/features/inbox-wire";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { CHAT_THREAD_WORDS } from "@repo/features/manager-chat-view";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  type MessageSearchHit,
} from "@repo/features/message-search-live";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  placeholderDrawnWithin,
  SURFACE_KIND,
  SURFACE_PLACEHOLDER,
  SURFACE_PLATFORM,
  SURFACE_SOURCE,
} from "@repo/features/surface-open";
import { TASK_SKILL_SOURCE } from "@repo/features/task-wire";
import {
  COMMENT_SUBJECT,
  IDLE_TASKS_VIEW,
  type ListedTasksView,
  TASK_SEARCH_PAUSE_MILLIS,
  TASKS_READ,
  type TasksSkillsParams,
} from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { INBOX_VIEW } from "@repo/settings/inbox-view";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { LANDED, LANDED_ATTRIBUTE } from "@repo/ui/landed";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { Effect } from "effect";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { runAppCommand } from "../app-commands.js";
import { prefetchAgentPlaces } from "../desktop/pages-on-demand.js";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import type { PanelSpan } from "../panel-spans.js";
import { installSurfaceOpenRecorder } from "../surface-open-span.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState, signedInAs } from "../testing/app-state.js";
import { drawAppWindow, layAppState, letAppWindowGo, settleWindow } from "../testing/app-window.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import { advanceFakeTimers, testQueryClientNow } from "../testing/copy-feedback.js";
import { openedSpans } from "../testing/recorded-spans.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { stagedChatReads } from "../testing/staged-chats.js";
import { newestToastAction, newestToastSays } from "../testing/toast.js";
import { undeliveredReplies } from "./inbox-undelivered.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const READER = "user-reader";

const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

const AGENT: ListedAgent = {
  id: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  taskId: TASK_ID,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Digest",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const MANAGER: ListedAgent = {
  ...AGENT,
  id: "9d2b7b50-4e3f-4e9c-9c77-7a5d8b3f4c32",
  title: "Release manager",
  kind: AGENT_KIND.MANAGER,
};

const TASKS: ListedTasksView = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  workspaces: [ACME],
  tasks: [
    {
      id: TASK_ID,
      workspaceId: ACME.id,
      name: "Weekly digest",
      createdAt: 1,
      updatedAt: 2,
      repository: null,
      agents: { total: 1, working: 0, pullRequestTotal: 0 },
    },
  ],
  taskAgents: [AGENT, MANAGER],
};

function note(id: string, title: string, said: readonly number[]): InboxItem {
  return {
    id,
    agentId: AGENT.id,
    key: id.slice(-4),
    revision: said.length,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    unread: true,
    thread: said.map((at) => ({
      id: `${id.slice(0, -4)}${at.toString().padStart(4, "0")}`,
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: `${title} at ${String(at)}.`,
      createdAt: at,
    })),
    postedAt: said[0] ?? 0,
    updatedAt: said.at(-1) ?? 0,
  };
}

const SUBJECT = note("a1b2c3d4-0000-4000-8000-000000000001", "Subject line drafted", [3_000]);

const BUTTON = note("a1b2c3d4-0000-4000-8000-000000000002", "Button wording picked", [4_000]);

function settled(item: InboxItem): InboxItem {
  return { ...item, status: INBOX_STATUS.CLOSED, unread: false, settledAt: item.updatedAt };
}

const SHIPPED = settled(note("a1b2c3d4-0000-4000-8000-000000000005", "Digest shipped", [2_000]));

const RENAMED = settled(note("a1b2c3d4-0000-4000-8000-000000000006", "Sender renamed", [1_000]));

const ASKED_WORDS = "Which address should the digest send from?";

const SENDER: InboxItem = {
  ...note("a1b2c3d4-0000-4000-8000-000000000003", "Digest sender", []),
  needsReply: true,
  thread: [
    {
      id: "f1b2c3d4-0000-4000-8000-000000000003",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: ASKED_WORDS,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "digest@acme.dev" }, { label: "news@acme.dev" }],
        status: INBOX_ASK_STATUS.OPEN,
      },
      createdAt: 6_000,
    },
  ],
  postedAt: 6_000,
  updatedAt: 6_000,
};

const SLACK_THREAD = "https://slack.com/archives/C0123/p1700000000000100";

const IN_SLACK = { slackMirrored: true, slackThreadUrl: SLACK_THREAD } as const;

const APART = {} as const;

function managerThread(
  seq: number,
  text: string,
  slack: typeof IN_SLACK | typeof APART,
): ManagerThreadView {
  const id = `chat-${String(seq)}`;

  return {
    agentId: MANAGER.id,
    rootId: id,
    rootSeq: seq,
    latestSeq: seq,
    replyCount: 0,
    managerTitle: "Release manager",
    managerFace: null,
    lastActivityAt: 7_000,
    unread: true,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root: {
      agentId: MANAGER.id,
      id,
      seq,
      clientKey: id,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text,
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: 7_000,
      editedAt: null,
      ...slack,
    },
    replies: [],
    askedEarlier: [],
  };
}

function itemsRead(items: readonly InboxItem[]) {
  return { rows: { [INBOX_SCOPE_KIND.TASK]: { [TASK_ID]: items } } };
}

async function openView(name: string): Promise<void> {
  const view = [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (choice) => choice.textContent === name,
  );

  expect(view, `the Inbox head offers ${name}`).toBeDefined();
  act(() => view?.click());
  await settleWindow();
}

function pressNamed(role: string, name: string): void {
  const press = [...document.querySelectorAll<HTMLElement>(`[role="${role}"], button`)].find(
    (each) =>
      (role === "button" || each.getAttribute("role") === role) &&
      each.textContent?.trim() === name,
  );

  expect(press, `the window offers ${name}`).toBeDefined();
  act(() => press?.click());
}

function openFeed(): Promise<void> {
  return openView("Feed");
}

function cardTitled(title: string): HTMLElement {
  const card = [...document.querySelectorAll<HTMLElement>("[data-place-key]")].find((each) =>
    each.textContent?.includes(title),
  );

  assert.ok(card, `the feed draws ${title}`);

  return card;
}

function drawnTitles(): readonly string[] {
  return [...document.querySelectorAll<HTMLElement>("[data-place-key]")].flatMap((card) =>
    [SUBJECT.title, BUTTON.title].filter((title) => card.textContent?.includes(title)),
  );
}

function handInbox(
  items: readonly InboxItem[],
  threads: readonly ManagerThreadView[] = [],
  landed = true,
  tasks: ListedTasksView = TASKS,
  chat: readonly ManagerChatLiveMessage[] = [],
  reads: Parameters<typeof handState>[1] = {},
): void {
  const { account } = signedInAs({ id: READER, email: "dana@example.com", name: "Dana Reyes" });

  handState(
    {},
    {
      account,
      tasks,
      inbox: {
        waiting: [],
        tasks: [
          {
            taskId: TASK_ID,
            items: items.length,
            updatedAt: Math.max(...items.map(({ updatedAt }) => updatedAt)),
          },
        ],
        failedRuns: [],
      },
      ...(landed ? { [LIVE_READ.INBOX_ITEMS]: itemsRead(items) } : undefined),
      ...stagedChatReads({
        chats: { [MANAGER.id]: { rows: { messages: chat }, kept: true } },
        readerThreads: { [READER]: { rows: { threads } } },
        items,
      }),
      ...reads,
    },
  );
}

function showMail(): void {
  onTestFinished(installFlagClient(fixtureFlagClient([FEATURE_FLAG.INBOX_VIEWS])));
}

function selectWords(within: HTMLElement, words: string): void {
  const text = [...within.querySelectorAll<HTMLElement>("p")].find(
    (each) => each.textContent === words,
  );

  assert.ok(text, `the card draws ${words}`);
  const range = document.createRange();
  range.selectNodeContents(text);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  act(() => text.dispatchEvent(new Event("pointerup", { bubbles: true })));
}

function replyPress(): HTMLButtonElement {
  const press = [...document.querySelectorAll<HTMLButtonElement>(".reply-to-selection button")][0];

  assert.ok(press, "Reply stands over the selected words");

  return press;
}

function lookAway(away: boolean): void {
  vi.spyOn(document, "hasFocus").mockReturnValue(!away);
  act(() => window.dispatchEvent(new Event(away ? "blur" : "focus")));
}

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installEditorLayout();
  window.localStorage.setItem("app.inboxShow", JSON.stringify("all"));
  window.localStorage.setItem("app.inboxWhose", JSON.stringify({ kind: "everyone" }));
  installScrollIntoView();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) =>
      Promise.resolve({ id: itemId, unread }),
  });
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(performance.now()));

    return 0;
  });
});

afterEach(() => {
  letAppWindowGo();
  testQueryClientNow().clear();
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
});

test("a window return leaves the feed in the order the reader left it, though activity came in while away", async () => {
  handInbox([SUBJECT, BUTTON]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);

  assert.deepEqual(drawnTitles(), [BUTTON.title, SUBJECT.title]);

  vi.spyOn(document, "hasFocus").mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("blur")));
  await settleWindow();

  await layAppState(() => ({
    [LIVE_READ.INBOX_ITEMS]: itemsRead([note(SUBJECT.id, SUBJECT.title, [3_000, 5_000]), BUTTON]),
  }));

  await settleWindow();

  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  act(() => window.dispatchEvent(new Event("focus")));
  await settleWindow();

  assert.deepEqual(drawnTitles(), [BUTTON.title, SUBJECT.title]);
});

test("the feed keeps its order while it stands open, and lays it anew by latest activity once the reader comes back to it", async () => {
  handInbox([SUBJECT, BUTTON]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);

  expect(drawnTitles(), "the feed lays its items newest first").toEqual([
    BUTTON.title,
    SUBJECT.title,
  ]);

  await layAppState(() => ({
    [LIVE_READ.INBOX_ITEMS]: itemsRead([note(SUBJECT.id, SUBJECT.title, [3_000, 5_000]), BUTTON]),
  }));
  await settleWindow();

  expect(drawnTitles(), "activity keeps the open feed in place").toEqual([
    BUTTON.title,
    SUBJECT.title,
  ]);

  const pill = document.querySelector(".ui-new-items");
  expect(pill?.textContent, "the pill names the card the reply landed on").toContain(
    "Weekly digest",
  );
  expect(pill?.closest(`.${REPLAY_PRIVATE}`), "replay masks that name").not.toBeNull();

  await visit(`/${ACME.slug}/settings`);
  await visit(`/${ACME.slug}/inbox`);

  expect(drawnTitles(), "coming back lays the feed by latest activity").toEqual([
    SUBJECT.title,
    BUTTON.title,
  ]);
});

test("Focus reads the card on show only while the window is focused", async () => {
  handInbox([SUBJECT, BUTTON]);
  const read: string[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) => {
      read.push(itemId);

      return Promise.resolve({ id: itemId, unread });
    },
  });

  const visit = await drawAppWindow();
  lookAway(true);
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openView("Focus");

  const onShow = () =>
    document.querySelector('[aria-roledescription="card stack"]')?.textContent ?? "";

  const shown = onShow().includes(BUTTON.title) ? BUTTON : SUBJECT;

  expect(read).toEqual([]);

  lookAway(false);
  await settleWindow();

  expect(read).toEqual([shown.id]);
});

test("an inbox left on Mail reads nothing while the flags load, and falls back to Focus once Mail is off", async () => {
  handInbox([SUBJECT, BUTTON]);
  window.localStorage.setItem("app.inboxView", JSON.stringify(INBOX_VIEW.MAIL));
  const read: string[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => {
      read.push(itemId);

      return { id: itemId, unread };
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  expect(document.querySelector('[aria-label="Inbox threads"]')).not.toBeNull();
  expect(read).toEqual([]);

  act(() => onTestFinished(installFlagClient(fixtureFlagClient())));
  await settleWindow();
  expect(document.querySelector('[aria-roledescription="card stack"]')).not.toBeNull();
});

test("Mail opens no thread on its own and reads each thread the reader opens, taking its row's unread dot", async () => {
  handInbox([SUBJECT, BUTTON], [], true, TASKS);
  showMail();
  const read: string[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => {
      read.push(itemId);
      await layAppState(() => ({
        [LIVE_READ.INBOX_ITEMS]: itemsRead(
          [SUBJECT, BUTTON].map((item) => (read.includes(item.id) ? { ...item, unread } : item)),
        ),
      }));

      return { id: itemId, unread };
    },
  });

  const visit = await drawAppWindow();
  lookAway(true);
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  pressNamed("button", "Focus");
  pressNamed("menuitemcheckbox", "Mail");
  await settleWindow();
  lookAway(false);
  await settleWindow();

  const rows = () => [
    ...document.querySelectorAll<HTMLElement>(
      '[aria-label="Inbox threads"] [data-place-key]:not([inert])',
    ),
  ];

  const dotted = () =>
    rows().flatMap((row) =>
      row.querySelector(".ui-unread-dot") === null
        ? []
        : [row.textContent?.includes(BUTTON.title) ? BUTTON.id : SUBJECT.id],
    );

  const open = async (title: string) => {
    act(() =>
      rows()
        .find((row) => row.textContent?.includes(title))
        ?.querySelector("button")
        ?.click(),
    );
    await settleWindow();
  };

  expect(read, "Mail opens no thread on its own").toEqual([]);
  expect(
    rows().map((row) =>
      row.querySelector(".actor-mark [data-provider]")?.getAttribute("data-provider"),
    ),
    "each row draws its agent's own mark, as its messages do",
  ).toEqual([MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.ANTHROPIC]);
  expect(
    rows().map((row) => row.querySelector(".ui-list-row-title")?.textContent),
    "each row names its agent, as its messages do",
  ).toEqual([AGENT.title, AGENT.title]);
  expect(dotted()).toEqual([BUTTON.id, SUBJECT.id]);
  expect(document.body.textContent).toContain("Choose a thread");

  await open(BUTTON.title);
  expect(read).toEqual([BUTTON.id]);
  expect(dotted()).toEqual([SUBJECT.id]);

  await open(SUBJECT.title);
  expect(read).toEqual([BUTTON.id, SUBJECT.id]);
  expect(dotted()).toEqual([]);
});

test("Mail rows draw a pull request's state in their previews, as the thread does", async () => {
  const address = "https://github.com/acme/app/pull/14905";
  const shipped = `[@#14905](${address}) has merged.`;

  const merged: InboxItem = {
    ...note("a1b2c3d4-0000-4000-8000-000000000008", "Digest merged", [5_000]),
    thread: [
      {
        id: "f1b2c3d4-0000-4000-8000-000000000008",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: shipped,
        createdAt: 5_000,
      },
    ],
  };

  const connected: ListedTasksView = {
    ...TASKS,
    workspaces: [{ ...ACME, github: { login: "acme", active: true } }],
  };

  handInbox([merged], [managerThread(1, shipped, APART)], true, connected);
  showMail();

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await layAppState(() => ({
    [LIVE_READ.LINK_STANDINGS]: {
      [ACME.id]: {
        [address]: {
          rows: {
            pullRequest: {
              number: 14905,
              title: "Connect GitHub not checked",
              url: address,
              state: PULL_REQUEST_STATE.MERGED,
            },
          },
        },
      },
    },
  }));
  await settleWindow();
  pressNamed("button", "Focus");
  pressNamed("menuitemcheckbox", "Mail");
  await settleWindow();

  const rows = [
    ...document.querySelectorAll<HTMLElement>(
      '[aria-label="Inbox threads"] [data-place-key]:not([inert])',
    ),
  ];

  expect(
    rows.map((row) =>
      row.querySelector('[role="img"][aria-label^="Pull request"]')?.getAttribute("aria-label"),
    ),
  ).toEqual(["Pull request #14905, merged", "Pull request #14905, merged"]);
});

test("Mail rows draw a video's still beside its name in their previews, from a task's thread and a Manager's", async () => {
  Object.assign(URL, { createObjectURL: () => "blob:still", revokeObjectURL: () => undefined });
  const recording = { contentType: CONVERSATION_MEDIA_TYPE.WEBM, base64: "AAAA" };

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) =>
      Promise.resolve({ id: itemId, unread }),
    [ACT_KIND.AGENTS_INBOX_ATTACHMENT]: () => Promise.resolve(recording),
    [ACT_KIND.AGENTS_PICTURE]: () => Promise.resolve(recording),
  });

  const replied: InboxItem = {
    ...SUBJECT,
    thread: [
      ...(SUBJECT.thread ?? []),
      {
        id: "f1b2c3d4-0000-4000-8000-000000000009",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        text: "It skips here",
        files: [
          {
            attachmentId: "recording-skip",
            name: "skip.webm",
            mediaType: CONVERSATION_MEDIA_TYPE.WEBM,
          },
        ],
        createdAt: 5_000,
      },
    ],
  };

  const thread = managerThread(1, "Launch video ready", APART);

  handInbox(
    [replied],
    [
      {
        ...thread,
        root: {
          ...thread.root,
          attachments: [
            {
              id: "recording-launch",
              mediaType: CONVERSATION_MEDIA_TYPE.WEBM,
              caption: "Launch preview",
            },
          ],
        },
      },
    ],
    true,
    TASKS,
  );
  showMail();

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  pressNamed("button", "Focus");
  pressNamed("menuitemcheckbox", "Mail");
  await settleWindow();

  const chips = [
    ...document.querySelectorAll<HTMLElement>(
      '[aria-label="Inbox threads"] [data-place-key] .ui-inline-ref',
    ),
  ].map((chip) => ({
    name: chip.textContent,
    still: chip.querySelector("video")?.getAttribute("src"),
  }));

  expect(chips).toEqual([
    { name: "Launch preview", still: "blob:still" },
    { name: "skip.webm", still: "blob:still" },
  ]);
});

test("Mail lists a read thread with no open ask only until the reader moves off it", async () => {
  handInbox([SUBJECT, BUTTON, SENDER], [], true, TASKS);
  showMail();
  const read: string[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => {
      read.push(itemId);
      await layAppState(() => ({
        [LIVE_READ.INBOX_ITEMS]: itemsRead(
          [SUBJECT, BUTTON, SENDER].map((item) =>
            read.includes(item.id) ? { ...item, unread } : item,
          ),
        ),
      }));

      return { id: itemId, unread };
    },
  });

  const visit = await drawAppWindow();
  lookAway(true);
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  pressNamed("button", "Focus");
  pressNamed("menuitemcheckbox", "Mail");
  await settleWindow();
  lookAway(false);
  await settleWindow();

  const rows = () => [
    ...document.querySelectorAll<HTMLElement>(
      '[aria-label="Inbox threads"] [data-place-key]:not([inert])',
    ),
  ];

  const listed = () =>
    rows().flatMap((row) =>
      [SENDER, BUTTON, SUBJECT].flatMap((item) =>
        row.textContent?.includes(item.title) ? [item.title] : [],
      ),
    );

  const open = async (title: string) => {
    act(() =>
      rows()
        .find((row) => row.textContent?.includes(title))
        ?.querySelector("button")
        ?.click(),
    );
    await settleWindow();
  };

  expect(listed()).toEqual([SENDER.title, BUTTON.title, SUBJECT.title]);

  await open(BUTTON.title);
  expect(listed(), "the thread being read stays").toEqual([
    SENDER.title,
    BUTTON.title,
    SUBJECT.title,
  ]);

  await open(SUBJECT.title);
  expect(listed(), "a read thread leaves once the reader moves off it").toEqual([
    SENDER.title,
    SUBJECT.title,
  ]);

  await open(SENDER.title);
  expect(listed(), "a read thread holding an open ask stays").toEqual([SENDER.title]);
  expect(read).toEqual([BUTTON.id, SUBJECT.id, SENDER.id]);
});

test("Mail keeps an answered thread open and in place until the reader steps off it", async () => {
  const scheduled = note("a1b2c3d4-0000-4000-8000-000000000007", "Digest scheduled", [8_000]);
  const asked = SENDER.thread?.[0];

  if (asked?.ask === undefined) throw new Error("the sender item asks");

  const answered: InboxItem = {
    ...SENDER,
    status: INBOX_STATUS.ANSWERED,
    unread: false,
    thread: [
      { ...asked, ask: { ...asked.ask, status: INBOX_ASK_STATUS.ANSWERED } },
      {
        id: "f1b2c3d4-0000-4000-8000-000000000009",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: READER, name: "Dana Reyes" },
        text: "digest@acme.dev",
        createdAt: 9_000,
      },
    ],
    updatedAt: 9_000,
  };

  handInbox([scheduled, SENDER, BUTTON], [], true, TASKS);
  showMail();
  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => ({ id: itemId, unread }),
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  pressNamed("button", "Focus");
  pressNamed("menuitemcheckbox", "Mail");
  await settleWindow();

  const rows = () => [
    ...document.querySelectorAll<HTMLElement>(
      '[aria-label="Inbox threads"] [data-place-key]:not([inert])',
    ),
  ];

  const listed = () =>
    rows().flatMap((row) =>
      [scheduled, SENDER, BUTTON].flatMap((item) =>
        row.textContent?.includes(item.title) ? [item.title] : [],
      ),
    );

  const mail = () => document.querySelector<HTMLElement>('section[aria-label="Mail"]');

  act(() =>
    rows()
      .find((row) => row.textContent?.includes(SENDER.title))
      ?.querySelector("button")
      ?.click(),
  );
  await settleWindow();
  expect(mail()?.textContent).toContain("2 of 3");

  await layAppState(() => ({ [LIVE_READ.INBOX_ITEMS]: itemsRead([scheduled, answered, BUTTON]) }));
  await settleWindow();

  expect(mail()?.textContent, "the answered thread stays open").toContain(ASKED_WORDS);
  expect(mail()?.textContent).not.toContain("Choose a thread");
  expect(listed(), "the answered thread keeps its place").toEqual([
    scheduled.title,
    SENDER.title,
    BUTTON.title,
  ]);
  expect(mail()?.textContent).toContain("2 of 3");

  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "j", bubbles: true, cancelable: true }),
    );
  });
  await settleWindow();

  expect(listed(), "the answered thread leaves once the reader steps off it").toEqual([
    scheduled.title,
    BUTTON.title,
  ]);
  expect(mail()?.textContent, "J opens the thread below it").toContain("2 of 2");
});

test.each([
  { flag: "on", personalName: "Alex", shown: "Alex", hidden: "Release manager" },
  { flag: "on", personalName: null, shown: "Release manager", hidden: "Alex" },
  { flag: "off", personalName: "Alex", shown: "Release manager", hidden: "Alex" },
])(
  "with the personal name flag $flag, a Manager whose personal name is $personalName reads $shown in the sidebar, its chat, and the Inbox",
  async ({ flag, personalName, shown, hidden }) => {
    onTestFinished(
      installFlagClient(
        fixtureFlagClient(flag === "on" ? [FEATURE_FLAG.MANAGER_PERSONAL_NAME] : []),
      ),
    );

    const manager = {
      ...MANAGER,
      personalName,
      taskId: null,
      startedBy: { userId: READER, name: "Dana Reyes" },
    };

    const thread = managerThread(1, "Cut the release tonight?", APART);

    handInbox([], [thread], true, { ...TASKS, listed: true, taskAgents: [AGENT, manager] }, [
      thread.root,
    ]);

    await prefetchAgentPlaces();
    const visit = await drawAppWindow();
    await visit(`/${ACME.slug}/agent/${MANAGER.id}`);
    await settleWindow();

    const sidebar = document.querySelector('nav[aria-label="Managers"]')?.textContent;
    expect(sidebar).toContain(shown);
    expect(sidebar).not.toContain(hidden);
    expect(document.querySelector(".ui-toolbar h1")?.textContent).toBe(shown);

    const message = document.querySelector(`[data-message-id="${thread.root.id}"]`)?.textContent;
    expect(message).toContain(shown);
    expect(message).not.toContain(hidden);

    await visit(`/${ACME.slug}/inbox`);
    await settleWindow();
    await openFeed();

    const card = cardTitled("Cut the release tonight?").textContent;
    expect(card).toContain(shown);
    expect(card).not.toContain(hidden);
  },
);

test("a Manager's Inbox tab offers the Inbox views over its own items, and the view chosen there is the Inbox's", async () => {
  const manager = {
    ...MANAGER,
    taskId: null,
    startedBy: { userId: READER, name: "Dana Reyes" },
    saidAt: 5_000,
    readThrough: 5_000,
  };

  const other = {
    ...manager,
    id: "0e3c8c61-5f4a-4fad-8d88-8b6e9c4f5d43",
    title: "Support manager",
  };

  const asked = "Ship the release notes tonight?";
  const elsewhere = "Close the stale support tickets?";
  const otherThread = managerThread(2, elsewhere, APART);

  handInbox(
    [SUBJECT],
    [
      managerThread(1, asked, APART),
      {
        ...otherThread,
        agentId: other.id,
        lastActivityAt: 8_000,
        root: { ...otherThread.root, agentId: other.id },
      },
    ],
    true,
    { ...TASKS, taskAgents: [AGENT, manager, other] },
  );

  await prefetchAgentPlaces();
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);

  const inboxTab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (tab) => tab.textContent?.startsWith("Inbox") === true,
  );

  expect(inboxTab, "the Manager's page offers its Inbox tab").toBeDefined();
  act(() => inboxTab?.click());
  await settleWindow();

  const chosenView = () =>
    document.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.textContent;

  expect(chosenView()).toBe("Focus");

  const focus = document.querySelector<HTMLElement>('section[aria-label="Focus"]');
  expect(focus?.textContent).toContain(asked);
  expect(focus?.textContent).not.toContain(elsewhere);

  await openFeed();
  await visit(`/${ACME.slug}/inbox`);

  expect(chosenView()).toBe("Feed");
});

test("Mail heads a thread with its subject, draws no place strip, and its toolbar puts it in Later and opens the thread below, until a refusal puts it back", async () => {
  const asking: InboxItem = {
    ...SENDER,
    addressed: true,
    waitsOn: { userId: READER, name: "Dana Reyes" },
  };

  handInbox([asking, BUTTON], [], true, TASKS);
  showMail();
  const put: unknown[] = [];
  const answer = Promise.withResolvers<never>();

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => ({ id: itemId, unread }),
    [ACT_KIND.LATER_PUT]: (params) => {
      put.push(params);

      return answer.promise;
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await layAppState(() => ({ [LIVE_READ.LATER]: { [READER]: { rows: [] } } }));
  await settleWindow();
  pressNamed("button", "Focus");
  pressNamed("menuitemcheckbox", "Mail");
  await settleWindow();

  const rows = () => [
    ...document.querySelectorAll<HTMLElement>(
      '[aria-label="Inbox threads"] [data-place-key]:not([inert])',
    ),
  ];

  act(() => rows()[0]?.querySelector("button")?.click());
  await settleWindow();

  const thread = () =>
    document.querySelector<HTMLElement>('section[aria-label="Mail"] .mail-thread');

  expect(thread()?.querySelector("h2")?.textContent).toBe(SENDER.title);
  expect(thread()?.textContent).toContain("Needs you");
  expect(thread()?.textContent, "the task's place strip is not drawn").not.toContain(
    "Weekly digest",
  );

  act(() =>
    [...document.querySelectorAll<HTMLElement>('section[aria-label="Mail"] button')]
      .findLast((button) => button.textContent === "Later")
      ?.click(),
  );
  await settleWindow();

  expect(put).toEqual([
    {
      subject: {
        kind: LATER_SUBJECT.MESSAGE,
        itemId: SENDER.id,
        messageId: "f1b2c3d4-0000-4000-8000-000000000003",
      },
      remindAt: null,
    },
  ]);
  expect(rows()).toHaveLength(1);
  expect(thread()?.querySelector("h2")?.textContent).toBe(BUTTON.title);

  answer.reject(new Error("The service is down."));
  await settleWindow();

  expect(rows()).toHaveLength(2);
});

async function openMail(): Promise<void> {
  const visit = await drawAppWindow();
  lookAway(true);
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  pressNamed("button", "Focus");
  pressNamed("menuitemcheckbox", "Mail");
  await settleWindow();
  lookAway(false);
  await settleWindow();
}

function mailRows(): readonly HTMLElement[] {
  return [
    ...document.querySelectorAll<HTMLElement>(
      '[aria-label="Inbox threads"] [data-place-key]:not([inert])',
    ),
  ];
}

async function openMailThread(title: string): Promise<void> {
  const row = mailRows().find((each) => each.textContent?.includes(title));

  act(() => row?.querySelector("button")?.click());
  await settleWindow();
}

function mailToolbar(): readonly string[] {
  return [...document.querySelectorAll<HTMLElement>('section[aria-label="Mail"] button')].flatMap(
    (button) =>
      button.closest('[class*="mail-bar"]') !== null && button.textContent
        ? [button.textContent]
        : [],
  );
}

function mailDismiss(): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(".mail-thread button")].find(
    (button) => button.textContent === "Dismiss",
  );
}

async function pressKey(key: string): Promise<void> {
  act(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
  await settleWindow();
}

test("Mail on a thread with no open ask offers Mark unread and Later, turns U between unread and read, and leaves E without an act", async () => {
  handInbox([SUBJECT, BUTTON], [], true, TASKS);
  showMail();
  const marked: boolean[] = [];
  const closed: string[] = [];
  const nodded: string[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => {
      marked.push(unread);
      await layAppState(() => ({
        [LIVE_READ.INBOX_ITEMS]: itemsRead([SUBJECT, { ...BUTTON, unread }]),
      }));

      return { id: itemId, unread };
    },
    [ACT_KIND.AGENTS_INBOX_CLOSE]: async ({ itemId }) => {
      closed.push(itemId);

      return { item: settled(BUTTON), taken: true };
    },
    [ACT_KIND.AGENTS_INBOX_ANSWER]: async ({ itemId }) => {
      nodded.push(itemId);

      return { item: BUTTON, taken: true };
    },
  });

  await openMail();
  await openMailThread(BUTTON.title);

  expect(mailToolbar()).toEqual(["Mark unread", "Later"]);
  expect(mailDismiss()).toBeUndefined();
  expect(marked, "opening the thread reads it").toEqual([false]);

  await pressKey("e");

  expect({ closed, nodded, marked }).toEqual({ closed: [], nodded: [], marked: [false] });
  expect(mailRows()).toHaveLength(2);
  expect(mailToolbar(), "E leaves the thread open").toEqual(["Mark unread", "Later"]);

  await pressKey("u");

  expect(marked).toEqual([false, true]);
  expect(mailToolbar(), "the thread stays open, unread").toEqual(["Mark read", "Later"]);

  await pressKey("u");

  expect(marked.at(-1)).toBe(false);
  expect(mailToolbar()).toEqual(["Mark unread", "Later"]);
});

test("Mail on an open ask offers the same toolbar as any thread, and U turns it between unread and read", async () => {
  handInbox([SENDER, BUTTON], [], true, TASKS);
  showMail();
  const marked: boolean[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => {
      marked.push(unread);
      await layAppState(() => ({
        [LIVE_READ.INBOX_ITEMS]: itemsRead([{ ...SENDER, unread }, BUTTON]),
      }));

      return { id: itemId, unread };
    },
  });

  await openMail();
  await openMailThread(SENDER.title);

  expect(mailToolbar()).toEqual(["Mark unread", "Later"]);
  expect(mailDismiss()).toBeDefined();

  await pressKey("u");

  expect(marked.at(-1)).toBe(true);
  expect(mailToolbar(), "the ask stays open, unread").toEqual(["Mark read", "Later"]);
  expect(mailDismiss()).toBeDefined();

  await pressKey("u");

  expect(marked.at(-1)).toBe(false);
  expect(mailToolbar()).toEqual(["Mark unread", "Later"]);
});

test.each(["E", "Dismiss"])(
  "%s on an open ask in Mail closes it unanswered, and Undo puts its thread back",
  async (way) => {
    handInbox([SENDER, BUTTON], [], true, TASKS);
    showMail();
    const closed: { readonly itemId: string; readonly clientKey: string }[] = [];
    const takenBack: { readonly itemId: string; readonly clientKey: string }[] = [];

    fakeActPort({
      [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => ({ id: itemId, unread }),
      [ACT_KIND.AGENTS_INBOX_CLOSE]: async ({ itemId, clientKey }) => {
        closed.push({ itemId, clientKey });

        return { item: settled(SENDER), taken: true };
      },
      [ACT_KIND.AGENTS_INBOX_TAKE_BACK]: async ({ itemId, clientKey }) => {
        takenBack.push({ itemId, clientKey });

        return { item: SENDER, outcome: INBOX_TAKE_BACK.TAKEN };
      },
    });

    await openMail();
    await openMailThread(SENDER.title);

    if (way === "E") await pressKey("e");
    else act(() => mailDismiss()?.click());

    await settleWindow();

    expect(closed.map(({ itemId }) => itemId)).toEqual([SENDER.id]);
    expect(mailRows().map((row) => row.textContent?.includes(BUTTON.title))).toEqual([true]);
    expect(mailDismiss(), "the thread below opens").toBeUndefined();
    expect(newestToastSays()).toContain("Dismissed");
    expect(newestToastSays()).toContain(SENDER.title);

    const undo = newestToastAction();

    expect(undo?.textContent).toBe("Undo");
    act(() => undo?.click());
    await settleWindow();

    expect(takenBack).toEqual(closed);
    expect(mailRows().some((row) => row.textContent?.includes(SENDER.title))).toBe(true);
  },
);

test("Mail on a Manager's Inbox tab opens one of its threads and steps to the next, on the Manager's page", async () => {
  const manager = {
    ...MANAGER,
    taskId: null,
    startedBy: { userId: READER, name: "Dana Reyes" },
    saidAt: 5_000,
    readThrough: 5_000,
  };

  const first = "Ship the release notes tonight?";
  const second = "Tag the release candidate now?";

  handInbox(
    [SUBJECT],
    [managerThread(1, first, APART), { ...managerThread(2, second, APART), lastActivityAt: 8_000 }],
    true,
    { ...TASKS, taskAgents: [AGENT, manager] },
  );
  showMail();

  await prefetchAgentPlaces();
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);
  pressNamed("tab", "Inbox");
  await settleWindow();
  pressNamed("button", "Focus");
  pressNamed("menuitemcheckbox", "Mail");
  await settleWindow();

  const rows = () => [
    ...document.querySelectorAll<HTMLElement>(
      '[aria-label="Inbox threads"] [data-place-key]:not([inert])',
    ),
  ];

  const open = async (words: string) => {
    act(() =>
      rows()
        .find((row) => row.textContent?.includes(words))
        ?.querySelector("button")
        ?.click(),
    );
    await settleWindow();
  };

  const mail = () => document.querySelector<HTMLElement>('section[aria-label="Mail"]');

  expect(mail()?.textContent).toContain("Choose a thread");

  await open(second);
  expect(mail()?.textContent).not.toContain("Choose a thread");
  expect(mail()?.textContent).toContain("1 of 2");

  await open(first);
  expect(mail()?.textContent).toContain("2 of 2");
});

test("Reply over an ask's selected words quotes them into the box that answers it", async () => {
  handInbox([SENDER]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  const card = cardTitled(SENDER.title);
  selectWords(card, ASKED_WORDS);
  act(() => replyPress().click());
  await settleWindow();

  assert.ok(composerEditor(card).textContent?.includes(ASKED_WORDS));
});

test.each([
  { select: "one", multiple: false, afterSecond: ["news@acme.dev"] },
  { select: "many", multiple: true, afterSecond: ["digest@acme.dev", "news@acme.dev"] },
])(
  "number keys pick a Focus card's options where the reader may pick $select, and leave digits typed in its reply alone",
  async ({ multiple, afterSecond }) => {
    const labels = ["digest@acme.dev", "news@acme.dev", "team@acme.dev"];

    const asking: InboxItem = {
      ...SENDER,
      thread: (SENDER.thread ?? []).map((each) => ({
        ...each,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: labels.map((label) => ({ label })),
          multiple,
          status: INBOX_ASK_STATUS.OPEN,
        },
      })),
    };

    handInbox([asking]);

    const visit = await drawAppWindow();
    await visit(`/${ACME.slug}/inbox`);
    await settleWindow();
    await openView("Focus");

    const stack = document.querySelector<HTMLElement>('[aria-roledescription="card stack"]');
    assert.ok(stack, "Focus draws its card");

    const picked = () =>
      labels.filter((label) =>
        [...stack.querySelectorAll('[aria-checked="true"]')].some((row) =>
          row.textContent?.includes(label),
        ),
      );

    const press = (target: Element, key: string) =>
      act(() => {
        target.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
        );
      });

    const editor = composerEditor(stack);
    act(() => editor.focus());
    press(editor, "1");
    expect(picked(), "a digit typed in the reply picks nothing").toEqual([]);
    act(() => editor.blur());

    press(document.body, "1");
    expect(picked()).toEqual(["digest@acme.dev"]);

    press(document.activeElement ?? document.body, "2");
    expect(picked()).toEqual(afterSecond);
  },
);

test("a reply the reader sends, or the agent answers, on a Focus card leaves the replies it drew standing", async () => {
  const read = note(SUBJECT.id, SUBJECT.title, [3_000, 5_000, 6_000]);

  const asking: InboxItem = {
    ...read,
    needsReply: true,
    unread: false,
    thread: (read.thread ?? []).map((each, at) =>
      at === 0
        ? {
            ...each,
            ask: {
              type: INBOX_ASK.DECIDE,
              options: [{ label: "Ship it" }, { label: "Hold it" }],
              status: INBOX_ASK_STATUS.OPEN,
            },
          }
        : each,
    ),
  };

  const drawn = `${SUBJECT.title} at 6000.`;
  const said = "Ship it as drafted.";

  handInbox([asking]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openView("Focus");

  const saidOnCard = (words: string) =>
    [...document.querySelectorAll<HTMLElement>('[aria-roledescription="card stack"] p')].some(
      (each) => each.textContent === words,
    );

  expect(saidOnCard(drawn), "the card draws its latest reply").toBe(true);

  const sent: InboxMessage = {
    id: "a1b2c3d4-0000-4000-8000-000000007000",
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    member: { userId: READER, name: "Dana Reyes" },
    text: said,
    createdAt: 7_000,
  };

  const lands = (later: readonly InboxMessage[], unread: boolean) =>
    layAppState(() => ({
      [LIVE_READ.INBOX_ITEMS]: itemsRead([
        {
          ...asking,
          revision: asking.revision + later.length,
          unread,
          thread: [...(asking.thread ?? []), ...later],
          updatedAt: later.at(-1)?.createdAt ?? asking.updatedAt,
        },
      ]),
    }));

  await lands([sent], false);
  await settleWindow();

  expect(saidOnCard(said), "the card draws the reader's reply").toBe(true);
  expect(saidOnCard(drawn), "the reply it drew before stays drawn").toBe(true);

  const answer = `${SUBJECT.title} at 8000.`;

  await lands(
    [
      sent,
      {
        id: "a1b2c3d4-0000-4000-8000-000000008000",
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: answer,
        createdAt: 8_000,
      },
    ],
    true,
  );

  await settleWindow();

  expect(saidOnCard(answer), "the card draws the agent's answer").toBe(true);
  expect(saidOnCard(said), "the reader's reply stays drawn").toBe(true);
  expect(saidOnCard(drawn), "the reply it drew first stays drawn").toBe(true);
});

test("a reply withdrawn after it lands on a Focus card leaves every reply it drew standing", async () => {
  const read = { ...note(SUBJECT.id, SUBJECT.title, [3_000, 5_000, 6_000]), readThrough: 4_000 };
  const earlier = `${SUBJECT.title} at 5000.`;
  const said = "Ship it as drafted.";

  handInbox([read]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openView("Focus");

  const saidOnCard = (words: string) =>
    [...document.querySelectorAll<HTMLElement>('[aria-roledescription="card stack"] p')].some(
      (each) => each.textContent === words,
    );

  expect(saidOnCard(earlier), "the card draws every reply since the reader's read").toBe(true);

  const answered = (thread: readonly InboxMessage[]) => ({
    [LIVE_READ.INBOX_ITEMS]: itemsRead([
      { ...read, revision: read.revision + 1, unread: false, readThrough: 7_000, thread },
    ]),
  });

  await layAppState(() =>
    answered([
      ...(read.thread ?? []),
      {
        id: "a1b2c3d4-0000-4000-8000-000000007000",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: READER, name: "Dana Reyes" },
        text: said,
        createdAt: 7_000,
      },
    ]),
  );

  await settleWindow();
  expect(saidOnCard(said), "the card draws the reader's reply").toBe(true);

  await layAppState(() => answered(read.thread ?? []));
  await settleWindow();

  expect(saidOnCard(said), "the withdrawn reply leaves the card").toBe(false);
  expect(saidOnCard(earlier), "the replies it drew before stay drawn").toBe(true);
});

test("a card's title draws the agent its stored title mentions as its chip, keeping a leading number", async () => {
  handInbox([
    note(
      "a1b2c3d4-0000-4000-8000-000000000004",
      `1. Ask [@Digest](https://vespin.dev/${ACME.slug}/agent/${AGENT.id}) about the sender`,
      [7_000],
    ),
  ]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  const title = cardTitled("about the sender").querySelector<HTMLElement>(".ui-feed-card-title");

  assert.ok(title, "the card draws its title");
  assert.match(title.textContent ?? "", /^1\. Ask .*Digest.* about the sender$/u);
  assert.ok(
    [...title.querySelectorAll("button, a, [role=button]")].some((press) =>
      press.textContent?.includes("Digest"),
    ),
    "the mention stands as a chip that opens the agent",
  );
});

test.each([
  { on: "the card on show", steps: [] },
  { on: "a card stepped back to", steps: ["Skip", "Previous card"] },
])("an answer or a reply sent on $on in Focus leaves it up until Mark read", async ({ steps }) => {
  handInbox([SENDER, BUTTON]);
  const sent: string[] = [];
  const closed: string[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => ({ id: itemId, unread }),
    [ACT_KIND.AGENTS_INBOX_CLOSE]: ({ itemId }) => {
      closed.push(itemId);

      return new Promise(() => undefined);
    },
    [ACT_KIND.AGENTS_INBOX_MESSAGE]: async ({ itemId }) => {
      sent.push(itemId);

      const item: InboxItem =
        itemId === BUTTON.id
          ? { ...BUTTON, revision: BUTTON.revision + 1, updatedAt: 8_000 }
          : {
              ...SENDER,
              revision: SENDER.revision + 1,
              status: INBOX_STATUS.ANSWERED,
              needsReply: false,
              unread: false,
              updatedAt: 7_000,
              thread: (SENDER.thread ?? []).map((each) =>
                each.ask === undefined
                  ? each
                  : {
                      ...each,
                      ask: { ...each.ask, status: INBOX_ASK_STATUS.ANSWERED },
                    },
              ),
            };

      await layAppState(() => ({
        [LIVE_READ.INBOX_ITEMS]: itemsRead(itemId === BUTTON.id ? [item] : [item, BUTTON]),
      }));

      return { item };
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openView("Focus");

  const stack = () => {
    const drawn = document.querySelector<HTMLElement>('[aria-roledescription="card stack"]');
    assert.ok(drawn, "Focus draws its card");

    return drawn;
  };

  const pressOn = (name: string) => {
    const press = [...stack().querySelectorAll<HTMLElement>("button")].find(
      (each) => each.getAttribute("aria-label") === name || each.textContent?.trim() === name,
    );

    assert.ok(press, `the card offers ${name}`);
    act(() => press.click());
  };

  const comesUp = (words: string) => vi.waitFor(() => expect(stack().textContent).toContain(words));

  await comesUp(ASKED_WORDS);

  for (const step of steps) {
    pressOn(step);
    await comesUp(step === "Skip" ? BUTTON.title : ASKED_WORDS);
  }

  pressOn("news@acme.dev");
  pressOn("Send");
  await settleWindow();
  expect(sent).toEqual([SENDER.id]);
  expect(stack().textContent, "the answered card stays up").toContain(ASKED_WORDS);

  pressOn("Mark read");
  await comesUp(BUTTON.title);
  expect(stack().textContent).not.toContain(ASKED_WORDS);

  typeInComposer(composerEditor(stack()), "Looks good.");
  pressOn("Send");
  await settleWindow();
  expect(sent).toEqual([SENDER.id, BUTTON.id]);
  expect(stack().textContent, "the card replied to stays up").toContain(BUTTON.title);
  expect(closed, "a send closes nothing").toEqual([]);

  pressOn("Mark read");
  await vi.waitFor(() => expect(document.body.textContent).toContain("All caught up"));
  expect(closed, "Mark read closes nothing").toEqual([]);
});

function focusStack(): HTMLElement {
  const stack = document.querySelector<HTMLElement>('[aria-roledescription="card stack"]');
  assert.ok(stack, "Focus draws its card");

  return stack;
}

function focusActs(): readonly (string | null)[] {
  return [...focusStack().querySelectorAll(".ui-card-stack-acts button")].map(
    (button) => button.textContent,
  );
}

function pressFocusAct(name: string): void {
  const press = [...focusStack().querySelectorAll<HTMLElement>(".ui-card-stack-acts button")].find(
    (button) => button.textContent === name,
  );

  assert.ok(press, `Focus offers ${name}`);
  act(() => press.click());
}

async function openFocus(): Promise<void> {
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await layAppState(() => ({ [LIVE_READ.LATER]: { [READER]: { rows: [] } } }));
  await settleWindow();
  await openView("Focus");
}

test.each(["E", "Mark read"])(
  "%s on a thread with no open ask in Focus reads it and goes to the next card, closing nothing",
  async (way) => {
    handInbox([BUTTON, SUBJECT]);
    const read: string[] = [];
    const closed: string[] = [];

    fakeActPort({
      [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => {
        if (!unread) read.push(itemId);

        return { id: itemId, unread };
      },
      [ACT_KIND.AGENTS_INBOX_CLOSE]: async ({ itemId }) => {
        closed.push(itemId);

        return { item: settled(BUTTON), taken: true };
      },
    });

    await openFocus();

    expect(focusStack().textContent).toContain(BUTTON.title);
    expect(focusActs()).toEqual(["Skip", "Mark read", "Later"]);
    read.length = 0;

    if (way === "E") await pressKey("e");
    else pressFocusAct(way);

    await vi.waitFor(() => expect(focusStack().textContent).toContain(SUBJECT.title));
    expect(read).toContain(BUTTON.id);
    expect(closed).toEqual([]);
  },
);

test.each(["E", "Dismiss ask"])(
  "%s on an open ask in Focus closes it unanswered, and Undo puts its card back",
  async (way) => {
    handInbox([SENDER, BUTTON]);
    const closed: { readonly itemId: string; readonly clientKey: string }[] = [];
    const takenBack: { readonly itemId: string; readonly clientKey: string }[] = [];

    fakeActPort({
      [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => ({ id: itemId, unread }),
      [ACT_KIND.AGENTS_INBOX_CLOSE]: async ({ itemId, clientKey }) => {
        closed.push({ itemId, clientKey });

        return { item: settled(SENDER), taken: true };
      },
      [ACT_KIND.AGENTS_INBOX_TAKE_BACK]: async ({ itemId, clientKey }) => {
        takenBack.push({ itemId, clientKey });

        return { item: SENDER, outcome: INBOX_TAKE_BACK.TAKEN };
      },
    });

    await openFocus();

    expect(focusStack().textContent).toContain(ASKED_WORDS);
    expect(focusActs()).toEqual(["Skip", "Later", "Dismiss ask"]);

    if (way === "E") await pressKey("e");
    else pressFocusAct(way);

    await vi.waitFor(() => expect(focusStack().textContent).toContain(BUTTON.title));
    await vi.waitFor(() => expect(newestToastSays()).toContain("Dismissed"));
    expect(closed.map(({ itemId }) => itemId)).toEqual([SENDER.id]);

    const undo = newestToastAction();

    expect(undo?.textContent).toBe("Undo");
    act(() => undo?.click());
    await settleWindow();
    expect(takenBack).toEqual(closed);

    pressFocusAct("Skip");
    await vi.waitFor(() => expect(focusStack().textContent).toContain(ASKED_WORDS));
    expect(focusActs()).toEqual(["Skip", "Later", "Dismiss ask"]);
  },
);

test("Focus's shortcut sheet names what E does on an ask and on any other thread", async () => {
  handInbox([SENDER]);
  await openFocus();
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "?", code: "Slash", shiftKey: true, bubbles: true }),
    );
  });
  await settleWindow();

  const sheet = document.querySelector('[role="dialog"]')?.textContent;

  expect(sheet).toContain("Dismiss askE");
  expect(sheet).toContain("Mark read and go to the next cardE");
  expect(sheet).toContain("Mark as read or unreadU");
  expect(sheet).not.toContain("Done and go");
});

test("a phone's Catch up counts what is left, sends the picked answer from its foot, and keeps Feed and Later in its menu", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );
  window.localStorage.setItem("app.inboxView", JSON.stringify(INBOX_VIEW.FEED));
  handInbox([SENDER, BUTTON], [], true, TASKS);
  const sent: (readonly string[] | undefined)[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => ({ id: itemId, unread }),
    [ACT_KIND.AGENTS_INBOX_MESSAGE]: ({ answers }) => {
      sent.push(answers?.choices);

      return new Promise(() => undefined);
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();

  const drawn = (selector: string) =>
    [...document.querySelectorAll<HTMLElement>(selector)].find(
      (each) => each.closest("[hidden]") === null,
    );

  const title = () => drawn("main:not([inert]) h1")?.textContent;
  const stack = () => document.querySelector('[aria-roledescription="card stack"]');

  expect(title()).toBe("2 left");
  expect(stack()?.textContent).toContain(ASKED_WORDS);

  pressNamed("button", "Send");
  await settleWindow();
  expect(sent, "nothing is sent before a pick").toEqual([]);
  expect(title()).toBe("2 left");

  pressNamed("button", "news@acme.dev");
  pressNamed("button", "Send");
  await settleWindow();
  expect(sent).toEqual([["news@acme.dev"]]);
  expect(title()).toBe("1 left");
  expect(stack()?.textContent).toContain(BUTTON.title);

  pressNamed("button", "Skip");
  await vi.waitFor(() => expect(title()).toBe("Catch up"));

  for (const view of ["Feed", "Later"]) {
    act(() => drawn('[aria-label="Catch up actions"]')?.click());
    pressNamed("menuitemcheckbox", view);
    await settleWindow();
    expect(stack()).toBeNull();
  }
});

test.each([
  { room: "phone", width: 390, act: "Send", multiple: false, picked: ["news@acme.dev"] },
  {
    room: "phone",
    width: 390,
    act: "Send",
    multiple: true,
    picked: ["news@acme.dev", "team@acme.dev"],
  },
  { room: "wide window", width: 1280, act: "Dismiss ask", multiple: false, picked: [] },
])(
  "Catch up on a $room starts a decision (multiple: $multiple) on $picked, and keeps what the reader picks or types instead",
  async ({ width, act: foot, multiple, picked }) => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, width, 844),
    );
    window.localStorage.setItem("app.inboxView", JSON.stringify(INBOX_VIEW.FOCUS));

    const asking: InboxItem = {
      ...SENDER,
      thread: (SENDER.thread ?? []).map((each) => ({
        ...each,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: ["digest@acme.dev", "news@acme.dev", "team@acme.dev"].map((label) => ({
            label,
          })),
          multiple,
          recommended: "news@acme.dev",
          recommendations: ["news@acme.dev", "team@acme.dev"],
          status: INBOX_ASK_STATUS.OPEN,
        },
      })),
    };

    handInbox([asking], [], true, TASKS);
    const sent: unknown[] = [];

    fakeActPort({
      [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => ({ id: itemId, unread }),
      [ACT_KIND.AGENTS_INBOX_MESSAGE]: ({ answers, text }) => {
        sent.push({ choices: answers?.choices, text });

        return new Promise(() => undefined);
      },
    });

    const visit = await drawAppWindow();
    await visit(`/${ACME.slug}/inbox`);
    await settleWindow();

    const stack = document.querySelector<HTMLElement>('[aria-roledescription="card stack"]');
    assert.ok(stack, "Catch up draws its card");

    const options = () => [
      ...stack.querySelectorAll<HTMLElement>(
        '[data-inbox-options] [role="radio"], [data-inbox-options] [role="checkbox"]',
      ),
    ];

    const chosen = () =>
      options().flatMap((option, at) =>
        option.getAttribute("aria-checked") === "true"
          ? [["digest@acme.dev", "news@acme.dev", "team@acme.dev"][at]]
          : [],
      );

    expect(chosen()).toEqual(picked);
    expect(stack.textContent).toContain(foot);

    if (picked.length === 0) return;

    for (const at of picked.map((label) => (label === "news@acme.dev" ? 1 : 2))) {
      act(() => options()[at]?.click());
    }

    expect(chosen(), "a cleared pick stays cleared").toEqual([]);

    act(() => options()[1]?.click());
    typeInComposer(stack, "From Monday");
    expect(chosen(), "typing keeps the pick").toEqual(["news@acme.dev"]);

    pressNamed("button", "Send");
    await settleWindow();
    expect(sent).toEqual([{ choices: ["news@acme.dev"], text: "From Monday" }]);
  },
);

test("a phone's Catch up sends the recommended option on one tap, with any words typed beside it", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );

  const recommending = (item: InboxItem, id: string): InboxItem => ({
    ...item,
    id,
    thread: (SENDER.thread ?? []).map((each) => ({
      ...each,
      id: `${each.id.slice(0, -1)}${id.slice(-1)}`,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "digest@acme.dev" }, { label: "news@acme.dev" }],
        recommended: "news@acme.dev",
        status: INBOX_ASK_STATUS.OPEN,
      },
    })),
  });

  handInbox(
    [recommending(SENDER, SENDER.id), recommending(SENDER, "a1b2c3d4-0000-4000-8000-000000000009")],
    [],
    true,
    TASKS,
  );
  const sent: unknown[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({ itemId, unread }) => ({ id: itemId, unread }),
    [ACT_KIND.AGENTS_INBOX_MESSAGE]: ({ answers, text }) => {
      sent.push({ choices: answers?.choices, text });

      return new Promise(() => undefined);
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();

  pressNamed("button", "Send");
  await settleWindow();

  const stack = document.querySelector<HTMLElement>('[aria-roledescription="card stack"]');
  assert.ok(stack, "the next card is drawn");
  typeInComposer(stack, "From Monday");
  pressNamed("button", "Send");
  await settleWindow();

  expect(sent).toHaveLength(2);
  expect(sent[0]).toMatchObject({ choices: ["news@acme.dev"] });
  expect(sent[1]).toEqual({ choices: ["news@acme.dev"], text: "From Monday" });
});

test("the Inbox opens again on the view the reader last chose, once the window is drawn anew", async () => {
  handInbox([SUBJECT, BUTTON]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await openFeed();

  letAppWindowGo();
  document.body.innerHTML = "";

  const visitAgain = await drawAppWindow();
  await visitAgain(`/${ACME.slug}/inbox`);

  const chosen = document.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
  expect(chosen?.textContent).toBe("Feed");
});

test("a Feed hidden behind Focus counts no loading picture as the Inbox's placeholder and times no open", async () => {
  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) =>
      Promise.resolve({ id: itemId, unread }),
    [ACT_KIND.AGENTS_INBOX_ATTACHMENT]: () => new Promise(() => undefined),
  });

  const pictured: InboxItem = {
    ...SUBJECT,
    thread: (SUBJECT.thread ?? []).map((message) => ({
      ...message,
      files: [{ attachmentId: "picture-draft", name: "draft.png", mediaType: "image/png" }],
    })),
  };

  handInbox([pictured]);
  const recorded: PanelSpan[] = [];
  onTestFinished(installSurfaceOpenRecorder((span) => recorded.push(span), SURFACE_PLATFORM.WEB));

  const threadsOpens = () =>
    openedSpans(recorded).filter(({ kind }) => kind === SURFACE_KIND.THREADS).length;

  const placeholderNow = () => {
    const now = performance.now();

    return placeholderDrawnWithin(SURFACE_KIND.THREADS, now, now);
  };

  const visit = await drawAppWindow();
  await layAppState(() => ({
    ...stagedChatReads({ readerThreads: { [READER]: { rows: { threads: [] } } } }),
  }));
  await visit(`/${ACME.slug}/inbox`);
  await openFeed();
  await vi.waitFor(() => expect(placeholderNow()).toBe(SURFACE_PLACEHOLDER.SPINNER));
  expect(threadsOpens()).toBe(1);

  await openView("Focus");
  expect(placeholderNow()).toBe(SURFACE_PLACEHOLDER.NONE);

  await visit(`/${ACME.slug}/settings`);
  await visit(`/${ACME.slug}/inbox`);
  expect(threadsOpens()).toBe(1);
});

test("a Manager's thread with no title draws its first line's picture, with its thumbnail, and mention as chips", async () => {
  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) =>
      Promise.resolve({ id: itemId, unread }),
    [ACT_KIND.AGENTS_PICTURE]: ({ pictureId }) =>
      Promise.resolve(
        pictureId === "picture-page"
          ? { contentType: "image/png", base64: "iVBORw0KGgo=" }
          : { failure: "not-found" },
      ),
  });

  const thread = managerThread(
    6,
    `T[Picture 1]his page broke, ask [@Digest](https://vespin.dev/${ACME.slug}/agent/${AGENT.id})`,
    APART,
  );

  handInbox(
    [SUBJECT],
    [
      {
        ...thread,
        root: {
          ...thread.root,
          attachments: [{ id: "picture-page", mediaType: "image/png", name: "Picture 1" }],
        },
      },
    ],
  );

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();

  const title = cardTitled("his page broke").querySelector<HTMLElement>(".ui-feed-card-title");

  expect(
    [...(title?.querySelectorAll<HTMLElement>(".ui-inline-ref") ?? [])].map(
      (chip) => chip.textContent,
    ),
  ).toEqual(["Picture 1", "Digest"]);
  expect(title?.textContent).not.toMatch(/\[Picture 1\]/u);
  expect(
    [...(title?.querySelectorAll<HTMLImageElement>("img") ?? [])].map((picture) => picture.src),
  ).toEqual(["data:image/png;base64,iVBORw0KGgo="]);
});

test("a Manager's thread card says Slack, linking the Slack thread, only where the thread is mirrored there", async () => {
  handInbox(
    [SUBJECT],
    [
      managerThread(1, "Cut the release tonight?", IN_SLACK),
      managerThread(2, "Hold the digest a day?", APART),
    ],
  );

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  const slackLinks = (title: string) =>
    [...cardTitled(title).querySelectorAll<HTMLAnchorElement>("a")].filter(
      (link) => link.textContent === "Slack",
    );

  assert.deepEqual(
    slackLinks("Cut the release tonight?").map((link) => link.href),
    [SLACK_THREAD],
  );
  assert.deepEqual(slackLinks("Hold the digest a day?"), []);
});

test.each(["a Manager's thread", "a task's thread"])(
  "a picture pressed in %s opens the viewer on it among the whole thread's pictures, and the arrows cross messages",
  async (held) => {
    const inChat = held === "a Manager's thread";
    const png = { contentType: "image/png", base64: "iVBORw0KGgo=" } as const;
    const read = () => Promise.resolve(png);
    fakeActPort({
      [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) =>
        Promise.resolve({ id: itemId, unread }),
      [ACT_KIND.AGENTS_PICTURE]: read,
      [ACT_KIND.AGENTS_INBOX_ATTACHMENT]: read,
    });

    const thread = managerThread(3, "Which header ships?", APART);
    const sent = [["Before"], ["Shared"], ["Shared", "After"]];

    const messages = sent.map((names, at) => ({
      ...thread.root,
      id: at === 0 ? thread.root.id : `chat-3-reply-${String(at)}`,
      seq: 3 + at,
      clientKey: `chat-3-${String(at)}`,
      threadRoot: at === 0 ? null : thread.rootId,
      createdAt: thread.root.createdAt + at,
      attachments: names.map((name) => ({
        id: `picture-${name}`,
        mediaType: png.contentType,
        width: 40,
        height: 30,
        byteCount: 8,
        name,
        caption: name,
      })),
    }));

    const [root = thread.root, ...replies] = messages;

    const item: InboxItem = {
      ...SUBJECT,
      thread: sent.map((names, at) => ({
        id: `f1b2c3d4-0000-4000-8000-00000000010${String(at)}`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: `Round ${String(at)}`,
        files: names.map((name) => ({
          attachmentId: `picture-${name}`,
          name: `${name}.png`,
          mediaType: png.contentType,
          width: 40,
          height: 30,
        })),
        createdAt: 4_000 + at,
      })),
    };

    handInbox(
      [inChat ? SUBJECT : item],
      inChat ? [{ ...thread, latestSeq: 5, replyCount: 2, root, replies }] : [],
    );

    const visit = await drawAppWindow();
    await visit(`/${ACME.slug}/inbox`);
    await settleWindow();
    await openFeed();

    const card = cardTitled(inChat ? thread.root.text : SUBJECT.title);

    const pictures = [...card.querySelectorAll("button")].filter((button) =>
      (button.getAttribute("aria-label") ?? "").includes("Shared"),
    );

    expect(pictures).toHaveLength(2);
    act(() => pictures.at(-1)?.click());
    await settleWindow();

    const viewer = () => document.querySelector(".attachment-viewer");
    const shown = () => viewer()?.querySelector("h2")?.textContent;

    const step = async (key: string) => {
      act(() => {
        viewer()?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
      await settleWindow();

      return shown();
    };

    expect(document.querySelectorAll(".attachment-viewer")).toHaveLength(1);
    expect(shown()).toBe("Shared.png");
    expect(await step("ArrowRight")).toBe("After.png");
    expect(await step("ArrowRight")).toBe("Before.png");
    expect(await step("ArrowRight")).toBe("Shared.png");
    expect(await step("ArrowRight")).toBe("Shared.png");
    expect(await step("ArrowRight")).toBe("After.png");
  },
);

test("a comment on a picture opened from a Manager's thread card is to its task's Manager", async () => {
  const pictureId = "f1b2c3d4-0000-4000-8000-000000000301";
  const threadId = "f1b2c3d4-0000-4000-8000-000000000302";
  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) =>
      Promise.resolve({ id: itemId, unread }),
    [ACT_KIND.AGENTS_PICTURE]: () =>
      Promise.resolve({ contentType: "image/png", base64: "iVBORw0KGgo=" }),
    [ACT_KIND.TASKS_COMMENT_MARK_READ]: () => Promise.resolve(false),
  });
  const thread = managerThread(3, "Which header ships?", APART);

  const attachments = [
    {
      id: pictureId,
      mediaType: "image/png",
      width: 40,
      height: 30,
      byteCount: 8,
      name: "Header",
      caption: "Header",
    },
  ];

  handInbox(
    [],
    [{ ...thread, root: { ...thread.root, attachments } }],
    true,
    {
      ...TASKS,
      tasks: TASKS.tasks.map((task) => ({
        ...task,
        manager: {
          agentId: MANAGER.id,
          name: "Release manager",
          face: { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.BLUE },
        },
      })),
    },
    [],
    {
      [LIVE_READ.DESCRIPTION_COMMENTS]: {
        [COMMENT_SUBJECT.DESCRIPTION]: {},
        [COMMENT_SUBJECT.PAGE]: {},
        [COMMENT_SUBJECT.MEDIA]: {
          [pictureId]: {
            rows: [
              {
                id: threadId,
                scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
                quote: "Header.png",
                media: { id: pictureId, region: { x: 0.2, y: 0.2, width: 0.3, height: 0.3 } },
                section: "",
                status: DESCRIPTION_COMMENT_STATUS.OPEN,
                entries: [
                  {
                    id: "entry-1",
                    kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
                    writer: { actor: "member", by: { userId: READER, name: "Dana Reyes" } },
                    at: 1,
                    words: "Tighten this gap",
                  },
                ],
                createdAt: 1,
                updatedAt: 1,
                revision: 1,
              },
            ],
          },
        },
      },
    },
  );

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  const press = async (within: ParentNode, name: string) => {
    const button = [...within.querySelectorAll("button")].find((each) =>
      (each.getAttribute("aria-label") ?? "").includes(name),
    );

    assert.ok(button, `${name} is drawn`);
    act(() => button.click());
    await settleWindow();
  };

  await press(cardTitled(thread.root.text), "Header");
  const viewer = document.querySelector(".attachment-viewer");
  assert.ok(viewer);
  await press(viewer, "Show comments");
  act(() => viewer.querySelector<HTMLElement>(`[data-thread="${threadId}"]`)?.click());
  await settleWindow();

  expect(viewer.querySelector("[data-comment-to]")?.textContent).toContain("Release manager");
});

test("a picture two questions share opens on the question it was pressed in", async () => {
  const png = { contentType: "image/png", base64: "iVBORw0KGgo=" } as const;
  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) =>
      Promise.resolve({ id: itemId, unread }),
    [ACT_KIND.AGENTS_INBOX_ATTACHMENT]: () => Promise.resolve(png),
  });

  const asked = (
    id: string,
    status: (typeof INBOX_ASK_STATUS)["REPLACED" | "OPEN"],
    createdAt: number,
  ): InboxMessage => ({
    id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text: "Which header?",
    ask: {
      type: INBOX_ASK.DECIDE,
      options: [
        {
          label: "Tall",
          media: [
            {
              type: INBOX_OPTION_MEDIA.FILE,
              attachmentId: "f1b2c3d4-0000-4000-8000-000000000204",
              mediaType: "image/png",
            },
          ],
        },
        { label: "Short" },
      ],
      status,
    },
    createdAt,
  });

  handInbox([
    {
      ...SUBJECT,
      thread: [
        asked("f1b2c3d4-0000-4000-8000-000000000201", INBOX_ASK_STATUS.REPLACED, 4_000),
        {
          id: "f1b2c3d4-0000-4000-8000-000000000202",
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          text: "The page behind it.",
          files: [{ attachmentId: "picture-page", name: "Page.png", mediaType: "image/png" }],
          createdAt: 4_001,
        },
        asked("f1b2c3d4-0000-4000-8000-000000000203", INBOX_ASK_STATUS.OPEN, 4_002),
      ],
    },
  ]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  const pressed = async (at: number) => {
    const thumbs = [...cardTitled(SUBJECT.title).querySelectorAll("button")].filter((button) =>
      (button.getAttribute("aria-label") ?? "").startsWith("Picture: "),
    );

    expect(thumbs).toHaveLength(2);
    act(() => thumbs[at]?.click());
    await settleWindow();
    const viewer = document.querySelector(".attachment-viewer");

    const places = [...(viewer?.querySelectorAll(".attachment-viewer-strip button") ?? [])];
    const place = places.findIndex((each) => each.getAttribute("aria-current") === "true");
    act(() => {
      viewer?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settleWindow();

    return [place, places.length];
  };

  expect(await pressed(0)).toEqual([0, 3]);
  expect(await pressed(1)).toEqual([2, 3]);
});

test("the reader's own reply on a Manager's thread card offers Edit, which opens it in place", async () => {
  const thread = managerThread(3, "Which branch ships tonight?", APART);
  const words = "Ship main tonight.";

  const reply = {
    ...thread.root,
    id: "chat-3-reply",
    seq: 4,
    clientKey: "chat-3-reply",
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: READER,
    authorName: "Dana Reyes",
    text: words,
    threadRoot: thread.rootId,
    createdAt: 7_500,
  };

  handInbox([SUBJECT], [{ ...thread, latestSeq: 4, replyCount: 1, replies: [reply] }]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  const said = [...cardTitled(thread.root.text).querySelectorAll<HTMLElement>("p")].find(
    (each) => each.textContent === words,
  );

  assert.ok(said, "the card draws the reader's reply");
  act(() => {
    said.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await settleWindow();

  const edit = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    (item) => item.querySelector(".ui-menu-item-label")?.textContent === "Edit",
  );

  assert.ok(edit, "the reply's menu offers Edit");
  act(() => edit.click());
  await settleWindow();

  assert.ok(
    [...cardTitled(thread.root.text).querySelectorAll<HTMLElement>("[contenteditable=true]")].some(
      (editor) => editor.textContent === words,
    ),
    "the reply opens in an editor holding its words",
  );
});

test("Edit on the reader's answer on a Manager's thread card opens the ask's picks, though only the thread's read holds the ask", async () => {
  const thread = managerThread(5, "Which branch ships tonight?", APART);
  const root = { ...thread.root, id: "c0ffee05", clientKey: "c0ffee05" };
  const asked = "e5a1c2d3-0000-4000-8000-000000000001";
  const answered = "e5a1c2d3-0000-4000-8000-000000000002";
  const answers = { ask: asked, reply: INBOX_REPLY.CHOSE, choices: ["main"] };

  const item: InboxItem = {
    ...note("e5a1c2d3-0000-4000-8000-000000000005", "Tonight's branch", []),
    agentId: MANAGER.id,
    key: root.id,
    status: INBOX_STATUS.ANSWERED,
    thread: [
      {
        id: asked,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: root.text,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "main" }, { label: "release-candidate" }],
          status: INBOX_ASK_STATUS.ANSWERED,
        },
        createdAt: 7_000,
      },
      {
        id: answered,
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: READER, name: "Dana Reyes" },
        text: "Ship main tonight.",
        answers,
        createdAt: 7_500,
      },
    ],
    postedAt: 7_000,
    updatedAt: 7_500,
  };

  const reply = {
    ...root,
    id: "c0ffee06",
    seq: 6,
    clientKey: "c0ffee06",
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: READER,
    authorName: "Dana Reyes",
    text: "Ship main tonight.",
    threadRoot: root.id,
    inboxMessageId: answered,
    answers,
    createdAt: 7_500,
  };

  handInbox(
    [SUBJECT],
    [{ ...thread, rootId: root.id, root, latestSeq: 6, replyCount: 1, replies: [reply] }],
  );

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();
  await layAppState((held) =>
    stagedChatReads(
      {
        threads: {
          [MANAGER.id]: { [root.id]: { rows: { messages: [reply], root, asks: [item] } } },
        },
      },
      held,
    ),
  );
  await settleWindow();

  const said = [...cardTitled(root.text).querySelectorAll<HTMLElement>("p")].find(
    (each) => each.textContent === reply.text,
  );

  assert.ok(said, "the card draws the reader's answer");
  act(() => {
    said.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await settleWindow();

  const edit = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    (each) => each.querySelector(".ui-menu-item-label")?.textContent === "Edit",
  );

  assert.ok(edit, "the answer's menu offers Edit");
  act(() => edit.click());
  await settleWindow();

  assert.match(
    cardTitled(root.text).textContent ?? "",
    /release-candidate/u,
    "the editor offers the ask's other pick",
  );
});

test("opening Handled reads the inbox's older page and draws its items there", async () => {
  handInbox([SUBJECT, SHIPPED]);
  const asked: (string | undefined)[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_OLDER_PAGE]: async ({ before }) => {
      asked.push(before);
      await layAppState(() => ({ [LIVE_READ.INBOX_OLDER]: itemsRead([RENAMED]) }));

      return {};
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();
  assert.deepEqual(asked, [], "a folded Handled reads nothing older");

  const handled = [...document.querySelectorAll<HTMLElement>("button")].find(
    (press) =>
      press.getAttribute("aria-expanded") === "false" && press.textContent?.includes("Handled"),
  );

  assert.ok(handled, "Handled stands folded");
  act(() => handled.click());
  await settleWindow();

  assert.deepEqual(asked, [undefined]);
  cardTitled(RENAMED.title);

  const shown = () =>
    [...document.querySelectorAll<HTMLElement>("button")].find(
      (press) =>
        press.getAttribute("aria-expanded") === "true" && press.textContent?.includes("Handled"),
    );

  act(() => shown()?.click());
  await settleWindow();
  act(() => handled.click());
  await settleWindow();
  assert.deepEqual(asked, [undefined], "folding and reopening Handled keeps its place");
});

test("an inbox landing after the window draws, with Handled folded, reads nothing older", async () => {
  handInbox([SUBJECT, SHIPPED], [], false);
  const asked: (string | undefined)[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_OLDER_PAGE]: async ({ before }) => {
      asked.push(before);

      return {};
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();
  await layAppState(() => ({ [LIVE_READ.INBOX_ITEMS]: itemsRead([SUBJECT, SHIPPED]) }));
  await settleWindow();

  cardTitled(SUBJECT.title);
  assert.deepEqual(asked, []);
});

test("an inbox drawn from a kept task list reads nothing older until the live list is read", async () => {
  handInbox([SUBJECT], [], true, { ...TASKS, listStatus: TASKS_READ.READING, listKept: true });
  const asked: (string | undefined)[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_OLDER_PAGE]: async ({ before }) => {
      asked.push(before);

      return {};
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();
  cardTitled(SUBJECT.title);
  assert.deepEqual(asked, [], "nothing older is asked before the live list is read");

  await layAppState(() => ({ tasks: TASKS }));
  await settleWindow();

  assert.deepEqual(asked, [undefined]);
});

test("an inbox with nothing handled yet pages its workspace's older items until one draws, with no Handled to open", async () => {
  handInbox([SUBJECT]);
  const asked: { readonly before?: string; readonly workspaceId?: string }[] = [];

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_OLDER_PAGE]: async (page) => {
      asked.push(page);

      if (page.before === undefined) return { next: "older" };
      await layAppState(() => ({ [LIVE_READ.INBOX_OLDER]: itemsRead([RENAMED]) }));

      return {};
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  assert.deepEqual(asked, [{ workspaceId: ACME.id }, { before: "older", workspaceId: ACME.id }]);
});

test("a card answering the reader's own line draws that line's picture and mention as chips in its pill, which stays one press", async () => {
  const line: ManagerChatLiveMessage = {
    ...managerThread(5, "", APART).root,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: READER,
    authorName: "Dana Reyes",
    text: `[Picture 1] Ask [@Digest](https://vespin.dev/${ACME.slug}/agent/${AGENT.id}) about [the logo](https://example.com/logo)`,
    attachments: [{ id: "picture-logo", mediaType: "image/png", name: "Picture 1" }],
  };

  const answer: InboxItem = {
    ...note("a1b2c3d4-0000-4000-8000-000000000007", "Logo fixed", [8_000]),
    agentId: MANAGER.id,
    fromMessage: {
      agentId: MANAGER.id,
      chatId: line.id,
      how: FROM_MESSAGE_HOW.NAMED,
      requesterUserId: READER,
    },
  };

  handInbox([answer], [], true, TASKS, [line]);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  const pill = cardTitled("Logo fixed").querySelector<HTMLElement>("[data-thread-from-message]");

  assert.ok(pill, "the card names the line it answers");
  assert.doesNotMatch(pill.textContent ?? "", /\[Picture 1\]/u);

  const chips = (within: HTMLElement) =>
    [...within.querySelectorAll<HTMLElement>(".ui-inline-ref .ui-inline-ref")].map(
      (chip) => chip.textContent,
    );

  assert.deepEqual(chips(pill), ["Picture 1", "Digest"]);

  const presses = [...pill.querySelectorAll("button, a[href], [tabindex]")].filter(
    (press) => press.closest("[inert]") === null,
  );

  assert.equal(presses.length, 1, "the pill is the line's one press and its one stop");
});

test("inbox feed composers offer /skill suggestions and draw skill chips for task-backed and Manager cards", async () => {
  const repoTasks: ListedTasksView = {
    ...TASKS,
    tasks: TASKS.tasks.map((task) => ({ ...task, repository: "acme/app" })),
    taskAgents: [
      { ...AGENT, repository: "acme/app" },
      { ...MANAGER, taskId: null, repository: null },
    ],
  };

  const taskAsk: InboxItem = {
    ...SENDER,
    thread: [
      ...(SENDER.thread ?? []),
      {
        id: "f1b2c3d4-0000-4000-8000-000000000004",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: { userId: READER, name: "Dana Reyes" },
        text: "Let's run /grill-me first.",
        createdAt: 6_500,
      },
    ],
  };

  const baseManagerThread = managerThread(9, "Should we cut the release now?", APART);

  const managerLine: ManagerThreadView = {
    ...baseManagerThread,
    root: {
      ...baseManagerThread.root,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: READER,
      authorName: "Dana Reyes",
      text: "Should we cut the release now? Use /grill-me first.",
    },
  };

  handInbox([taskAsk], [managerLine], true, repoTasks, [managerLine.root]);

  const asked: TasksSkillsParams[] = [];

  fakeActPort({
    [ACT_KIND.TASKS_SKILLS]: async (params) => {
      asked.push(params);

      return {
        skills: {
          repository: "repository" in params ? (params.repository ?? null) : null,
          branch: null,
          skills: [
            {
              name: "grill-me",
              description: "Interview about the plan.",
              source: TASK_SKILL_SOURCE.WORKSPACE,
            },
          ],
        },
      };
    },
  });

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  const taskCard = cardTitled(taskAsk.title);
  typeInComposer(taskCard, "/grill");
  await settleWindow();

  expect(asked).toContainEqual({ workspaceId: ACME.id, repository: "acme/app" });

  const taskOption = [...document.querySelectorAll<HTMLElement>("[role='option']")].find((each) =>
    each.textContent?.includes("/grill-me"),
  );

  expect(taskOption).toBeDefined();
  pressInComposer(taskCard, "Enter");
  await settleWindow();

  expect(composerEditor(taskCard).querySelector("[data-skill-ref]")?.textContent).toContain(
    "/grill-me",
  );
  expect(taskCard.querySelectorAll("[data-skill-ref]").length).toBeGreaterThanOrEqual(2);

  const managerCard = cardTitled("Release manager");
  typeInComposer(managerCard, "/grill");
  await settleWindow();

  expect(asked).toContainEqual({ workspaceId: ACME.id });

  const managerOption = [...document.querySelectorAll<HTMLElement>("[role='option']")].find(
    (each) => each.textContent?.includes("/grill-me"),
  );

  expect(managerOption).toBeDefined();
  pressInComposer(managerCard, "Enter");
  await settleWindow();

  expect(composerEditor(managerCard).querySelector("[data-skill-ref]")?.textContent).toContain(
    "/grill-me",
  );
  expect(managerCard.querySelectorAll("[data-skill-ref]").length).toBeGreaterThanOrEqual(2);

  const openThread = (within: HTMLElement): HTMLElement => {
    const press = within.querySelector<HTMLButtonElement>(
      `button[aria-label="${CHAT_THREAD_WORDS.REPLY}"]`,
    );

    expect(press).not.toBeNull();
    act(() => press?.click());

    const pane = document.querySelector<HTMLElement>(".ui-side-split-pane");

    if (pane === null) throw new Error("side thread pane is open");

    return pane;
  };

  const taskPane = openThread(taskCard);
  await settleWindow();

  typeInComposer(taskPane, "/grill");
  await settleWindow();

  expect(
    [...document.querySelectorAll<HTMLElement>("[role='option']")].find((each) =>
      each.textContent?.includes("/grill-me"),
    ),
  ).toBeDefined();
  pressInComposer(taskPane, "Enter");
  await settleWindow();

  expect(composerEditor(taskPane).querySelector("[data-skill-ref]")?.textContent).toContain(
    "/grill-me",
  );
  expect(taskPane.querySelectorAll("[data-skill-ref]").length).toBeGreaterThanOrEqual(2);

  const managerPane = openThread(managerCard);
  await settleWindow();

  typeInComposer(managerPane, "/grill");
  await settleWindow();

  expect(
    [...document.querySelectorAll<HTMLElement>("[role='option']")].find((each) =>
      each.textContent?.includes("/grill-me"),
    ),
  ).toBeDefined();
  pressInComposer(managerPane, "Enter");
  await settleWindow();

  expect(composerEditor(managerPane).querySelector("[data-skill-ref]")?.textContent).toContain(
    "/grill-me",
  );
  expect(managerPane.querySelectorAll("[data-skill-ref]").length).toBeGreaterThanOrEqual(2);
});

test("a card answering a reader's ask pick in a thread labels the pill with the pick and hovers to its message card", async () => {
  const rootId = "chat-thread-root";
  const replyId = "chat-thread-reply";
  const askId = "f1b2c3d4-0000-4000-8000-000000000099";

  const reply: ManagerChatLiveMessage = {
    ...managerThread(6, "", APART).root,
    id: replyId,
    threadRoot: rootId,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: READER,
    authorName: "Dana Reyes",
    text: "",
    answers: {
      ask: askId,
      reply: INBOX_REPLY.CHOSE,
      choices: ["Design a 3-style autonomy picker"],
    },
  };

  const attachmentOnly: ManagerChatLiveMessage = {
    ...managerThread(7, "", APART).root,
    id: "chat-file-only",
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: READER,
    authorName: "Dana Reyes",
    text: "",
    attachments: [{ id: "file-spec", mediaType: "application/pdf", name: "spec.pdf" }],
  };

  const pickedCard: InboxItem = {
    ...note("a1b2c3d4-0000-4000-8000-000000000008", "Autonomy picker drafted", [9_000]),
    agentId: MANAGER.id,
    fromMessage: {
      agentId: MANAGER.id,
      chatId: replyId,
      threadRoot: rootId,
      how: FROM_MESSAGE_HOW.NAMED,
      requesterUserId: READER,
    },
  };

  const fileCard: InboxItem = {
    ...note("a1b2c3d4-0000-4000-8000-000000000009", "Spec reviewed", [10_000]),
    agentId: MANAGER.id,
    fromMessage: {
      agentId: MANAGER.id,
      chatId: attachmentOnly.id,
      how: FROM_MESSAGE_HOW.NAMED,
      requesterUserId: READER,
    },
  };

  const { account } = signedInAs({ id: READER, email: "dana@example.com", name: "Dana Reyes" });

  handState(
    {},
    {
      account,
      tasks: TASKS,
      inbox: {
        waiting: [],
        tasks: [{ taskId: TASK_ID, items: 2, updatedAt: 10_000 }],
        failedRuns: [],
      },
      [LIVE_READ.INBOX_ITEMS]: itemsRead([pickedCard, fileCard]),
      ...stagedChatReads({
        chats: { [MANAGER.id]: { rows: { messages: [attachmentOnly] }, kept: true } },
        threads: { [MANAGER.id]: { [rootId]: { rows: { messages: [reply] }, kept: true } } },
        readerThreads: { [READER]: { rows: { threads: [] }, kept: true } },
      }),
    },
  );

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await settleWindow();
  await openFeed();

  const pickedPill = cardTitled("Autonomy picker drafted").querySelector<HTMLElement>(
    "[data-thread-from-message]",
  );

  expect(pickedPill).not.toBeNull();
  expect(pickedPill?.textContent).toContain('Chose "Design a 3-style autonomy picker"');

  const filePill = cardTitled("Spec reviewed").querySelector<HTMLElement>(
    "[data-thread-from-message]",
  );

  expect(filePill).not.toBeNull();
  expect(filePill?.textContent).toContain("spec.pdf");

  const chip = pickedPill?.querySelector<HTMLElement>("[data-mention-ref]");
  expect(chip).not.toBeNull();

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  document.documentElement.dataset.keyboard = "true";

  try {
    act(() => {
      chip?.focus();
      vi.advanceTimersByTime(MOTION_DELAY_MS.HINT);
    });
    await settleWindow();

    const hoverCard = document.querySelector<HTMLElement>("[data-message-card]");
    expect(hoverCard).not.toBeNull();
    expect(hoverCard?.textContent).toContain("Dana Reyes");
    expect(hoverCard?.textContent).toContain('Chose "Design a 3-style autonomy picker"');
    expect(hoverCard?.textContent).toContain("In a thread in");
    expect(hoverCard?.textContent).toContain("Release manager");
  } finally {
    delete document.documentElement.dataset.keyboard;
    vi.useRealTimers();
  }
});

test.each([
  { view: "Feed", from: "inbox", later: false },
  { view: "Mail", from: "inbox", later: false },
  { view: "Mail", from: "inbox", later: true },
  { view: "Mail", from: "drafts", later: false },
])(
  "a message hit on a folded Inbox reply, picked from $from with $view chosen (in Later: $later), stays in $view, opens its card unfolded, and lands on that reply",
  async ({ view, from, later }) => {
    const thread: InboxItem = {
      ...note("a1b2c3d4-0000-4000-8000-000000000007", "Rollout plan", [1_000, 2_000, 3_000, 4_000]),
      unread: false,
      ...(later ? { remindAt: Date.now() + 86_400_000 } : undefined),
    };

    const reply = thread.thread?.[1];
    assert.ok(reply, "the thread holds a reply before its latest");

    const hit: MessageSearchHit = {
      rank: 0,
      kind: MESSAGE_SEARCH_KIND.INBOX_THREAD,
      field: MESSAGE_SEARCH_FIELD.MESSAGE,
      id: reply.id,
      placeId: thread.id,
      placeName: thread.title,
      workspaceId: ACME.id,
      agentId: AGENT.id,
      chatId: null,
      threadRoot: null,
      itemId: thread.id,
      taskId: TASK_ID,
      taskNumber: null,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: AGENT.title,
      at: reply.createdAt,
      snippet: reply.text,
      marks: [[0, 7]],
    };

    fakeActPort({
      [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) =>
        Promise.resolve({ id: itemId, unread }),
      [ACT_KIND.AGENTS_MESSAGE_SEARCH]: () => Promise.resolve({ hits: [hit] }),
    });
    handInbox([thread, BUTTON], [], true, TASKS);
    showMail();
    window.localStorage.setItem(
      "app.inboxView",
      JSON.stringify(view === "Mail" ? INBOX_VIEW.MAIL : INBOX_VIEW.FEED),
    );
    const visit = await drawAppWindow();
    await visit(`/${ACME.slug}/${from}`);
    await settleWindow();

    const shownReply = () =>
      [...document.querySelectorAll<HTMLElement>(`[data-message-id="${reply.id}"]`)].find(
        (each) => each.closest("[hidden]") === null,
      );

    const folded = shownReply();

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    act(() => runAppCommand(APP_COMMAND.COMMAND_PALETTE));
    const field = document.querySelector<HTMLInputElement>('[role="dialog"] input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    assert.ok(field && setter, "the palette's field is drawn");
    act(() => {
      setter.call(field, "Rollout");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await advanceFakeTimers(TASK_SEARCH_PAUSE_MILLIS);
    vi.useRealTimers();
    await settleWindow();

    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((each) =>
      each.textContent?.includes(reply.text),
    );

    assert.ok(option, "the palette draws the reply's hit");
    act(() => option.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await settleWindow();

    const mail = document.querySelector('section[aria-label="Mail"]');

    expect({
      folded,
      landed: shownReply()?.getAttribute(LANDED_ATTRIBUTE),
      inMail: mail?.contains(shownReply() ?? null) ?? false,
    }).toEqual({ folded: undefined, landed: LANDED.AROUND, inMail: view === "Mail" });

    if (mail === null) return;

    const other = [...mail.querySelectorAll<HTMLElement>("[data-place-key]")].find((row) =>
      row.textContent?.includes(BUTTON.title),
    );

    act(() => other?.querySelector("button")?.click());
    await settleWindow();
    expect(shownReply()).toBeUndefined();
    expect(mail.textContent).toContain(`${BUTTON.title} at 4000.`);
  },
);

test("Later and its overdue count hold the shown workspace's items alone, for a member of two", async () => {
  const personal = { ...ACME, id: "workspace-personal", name: "Personal", slug: "personal" };

  const laterIn = (workspaceId: string, title: string, remindAt: number | null): LaterLiveRow => ({
    id: `${workspaceId} ${title}`,
    workspaceId,
    subject: {
      kind: LATER_SUBJECT.MESSAGE,
      messageId: `${title} message`,
      agentId: AGENT.id,
      chatId: null,
      threadRoot: null,
      itemId: `${title} item`,
      taskId: null,
      title,
      authorUserId: null,
      authorName: null,
      preview: "",
      sentAt: 1_000,
    },
    savedAt: 1_000,
    remindAt,
    completedAt: null,
  });

  handInbox([SUBJECT], [], true, { ...TASKS, workspaces: [ACME, personal] });

  const laterOf = async ({ id, slug }: typeof ACME) => {
    window.localStorage.setItem("app.chosenWorkspace", JSON.stringify(id));
    const visit = await drawAppWindow();

    await layAppState(() => ({
      [LIVE_READ.LATER]: {
        [READER]: {
          rows: [
            laterIn(ACME.id, "Acme overdue", 1_000),
            laterIn(ACME.id, "Acme aside", null),
            laterIn(personal.id, "Personal overdue", 1_000),
            laterIn(personal.id, "Personal aside", null),
            laterIn(personal.id, "Personal second aside", null),
          ],
        },
      },
    }));

    await visit(`/${slug}/inbox`);
    await settleWindow();

    const button = [...document.querySelectorAll<HTMLElement>("button")].find((each) =>
      /^Later\d*$/.test(each.textContent?.trim() ?? ""),
    );

    assert.ok(button, "the Inbox head offers Later");
    const count = button.textContent?.trim();
    act(() => button.click());
    await settleWindow();

    const listed = [
      ...document.querySelectorAll<HTMLElement>('section[aria-label="Later"] li'),
    ].flatMap(
      (row) => /(Acme|Personal)( second)? (overdue|aside)/.exec(row.textContent ?? "")?.[0] ?? [],
    );

    letAppWindowGo();

    return { count, listed };
  };

  assert.deepEqual(await laterOf(ACME), {
    count: "Later1",
    listed: ["Acme overdue", "Acme aside"],
  });
  assert.deepEqual(await laterOf(personal), {
    count: "Later1",
    listed: ["Personal overdue", "Personal aside", "Personal second aside"],
  });
});

test("an Inbox item opened beside the feed times its open with how many messages it drew, and none of its words", async () => {
  handInbox([SUBJECT, BUTTON]);
  const recorded: PanelSpan[] = [];
  onTestFinished(installSurfaceOpenRecorder((span) => recorded.push(span), SURFACE_PLATFORM.WEB));

  const itemOpens = () =>
    openedSpans(recorded).filter(({ kind }) => kind === SURFACE_KIND.INBOX_ITEM);

  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/inbox`);
  await openFeed();
  expect(itemOpens(), "a card in the feed is not an item opened").toEqual([]);

  onTestFinished(() => undeliveredReplies.set(() => []));
  act(() =>
    undeliveredReplies.set(() => [
      {
        key: "reply-not-delivered",
        taskId: TASK_ID,
        itemId: SUBJECT.id,
        text: "Ship it",
        attachments: [],
        files: 0,
        at: 1,
        why: "",
      },
    ]),
  );

  const reply = [...cardTitled(SUBJECT.title).querySelectorAll<HTMLElement>("button")].find(
    (each) => each.getAttribute("aria-label") === CHAT_THREAD_WORDS.REPLY,
  );

  act(() => reply?.click());
  await settleWindow();

  expect(itemOpens()).toEqual([
    {
      kind: SURFACE_KIND.INBOX_ITEM,
      source: SURFACE_SOURCE.LOCAL,
      switched: true,
      rows: (SUBJECT.thread?.length ?? 0) + 1,
    },
  ]);
  expect(JSON.stringify(recorded.map((span) => span.attributes()))).not.toContain(SUBJECT.title);
});
