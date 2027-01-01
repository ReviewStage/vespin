// @vitest-environment jsdom

import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentContext,
  type AgentTranscriptMessage,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MANAGER_CHAT_INTRO } from "@repo/features/manager-greeting";
import { MANAGER_VIEW, MANAGER_VIEW_WORDS } from "@repo/features/manager-overview-model";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { KeptPane } from "@repo/ui";
import { holdFrames, settleFrames } from "@repo/ui/testing/frames";
import { relayout } from "@repo/ui/testing/resize-observer";
import { MESSAGE_ROLE, TURN_STATUS } from "@repo/wire";
import { MANAGER_BACKGROUND_KIND } from "@repo/wire/agents";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useParams,
} from "@tanstack/react-router";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { RoutedExitsProvider } from "../places/routed-exits.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { ShellRoomContext } from "../stage-room.js";
import { type MessageReveal, MessageRevealProvider } from "../tasks/message-links.js";
import { FAKE_ANSWER, fakeActPortCalls, fakeActs } from "../testing/app-bridge.js";
import {
  handState,
  type ListedAppState,
  stateWith,
  writeExperiments,
} from "../testing/app-state.js";
import { layAppState } from "../testing/app-window.js";
import { editorBundleLanded, installEditorLayout } from "../testing/composer.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { stagedChatReads } from "../testing/staged-chats.js";
import { pushedTranscripts, tasksControl } from "../testing/tasks-control.js";
import { AgentRoutePage } from "./desktop-agent-page.js";
import { ManagerPagesHeld } from "./manager-page-held.js";
import type { TaskHeadBack } from "./phone-head.js";

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const READER = { userId: "user-reader", name: "Dana Reyes" };

const MANAGER: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

const ROOT_MESSAGE: ManagerChatLiveMessage = {
  id: "00000001",
  seq: 1,
  clientKey: "key-00000001",
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: MANAGER.title ?? "Release manager",
  text: "Ready to cut the release.",
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 1_000,
  editedAt: null,
};

const THREAD_REPLY: ManagerChatLiveMessage = {
  id: "00000002",
  seq: 2,
  clientKey: "key-00000002",
  authorKind: MANAGER_CHAT_AUTHOR.PERSON,
  authorUserId: READER.userId,
  authorName: READER.name,
  text: "Let us wait for green checks.",
  attachments: [],
  threadRoot: ROOT_MESSAGE.id,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 2_000,
  editedAt: null,
};

const OLDER_ROOT: ManagerChatLiveMessage = {
  ...ROOT_MESSAGE,
  id: "0000000a",
  seq: 0,
  clientKey: "key-0000000a",
  text: "Which branch do we cut from?",
  createdAt: 500,
};

const TRANSCRIPT_LINE_ID = "9a3f1c52-7f0e-4a75-9d8b-2f1f6f0c7e11";

const TRANSCRIPT: readonly AgentTranscriptMessage[] = [
  {
    id: TRANSCRIPT_LINE_ID,
    role: MESSAGE_ROLE.USER,
    parts: [{ type: "text", text: "Ship the release." }],
  },
  {
    id: "turn-1",
    role: MESSAGE_ROLE.ASSISTANT,
    parts: [{ type: "step-start" }, { type: "text", text: "Reading the release notes." }],
    startedAt: 2_000,
    finishedAt: 8_000,
  },
];

const CONTEXT: AgentContext = {
  inputTokens: 84_000,
  windowTokens: 200_000,
  compactionThresholdTokens: 160_000,
  outputTokens: 1_240,
  measuredAt: 1_000,
  estimated: { systemPromptTokens: 9_800, toolDefinitionTokens: 21_300 },
};

const ASKS = [
  { id: "a1b2c3d4-0000-4000-8000-000000000001", title: "Ship v0.78.0 tonight?" },
  { id: "a1b2c3d4-0000-4000-8000-000000000002", title: "Post the changelog?" },
] as const;

const roots: Root[] = [];

function managerPageState(
  landed: boolean,
  developer = false,
  agent: ListedAgent = MANAGER,
): Partial<ListedAppState> {
  const chat = { rows: { messages: [ROOT_MESSAGE] }, kept: true } as const;

  const thread = {
    [ROOT_MESSAGE.id]: { rows: { root: ROOT_MESSAGE, messages: [THREAD_REPLY] }, kept: true },
  } as const;

  const settings = stateWith({}, {}).settings;

  return {
    ...(settings === undefined
      ? undefined
      : { settings: { ...settings, stored: { ...settings.stored, developerMode: developer } } }),
    tasks: { ...IDLE_TASKS_VIEW, taskAgents: [agent] },
    ...(landed
      ? stagedChatReads({ chats: { [MANAGER.id]: chat }, threads: { [MANAGER.id]: thread } })
      : undefined),
    [LIVE_READ.INBOX_ITEMS]: {
      rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: [] } },
      kept: true,
    },
  };
}

async function mountManagerPage(
  landed = true,
  onRevealed: (ask: number) => void = () => undefined,
  developer = false,
  address = `/acme/agent/${MANAGER.id}`,
  agent: ListedAgent = MANAGER,
  room: ShellRoom = SHELL_ROOM.WIDE,
  away?: TaskHeadBack,
  people: readonly string[] = [],
) {
  fakeActs({
    act: ({ kind, payload }) =>
      Promise.resolve(
        kind === ACT_KIND.AGENTS_MEMBERS && people.length > 0
          ? {
              status: FAKE_ANSWER.DONE,
              value: {
                agentId: agent.id,
                members: people.map((userId, at) => ({ userId, owner: at === 0 })),
                taskCount: 0,
              },
            }
          : kind === ACT_KIND.AGENTS_PICTURE
            ? {
                status: FAKE_ANSWER.DONE,
                value: { contentType: "image/webp", base64: payload.pictureId },
              }
            : kind === ACT_KIND.POOL_ROWS_OLDER
              ? { status: FAKE_ANSWER.DONE, value: { more: false } }
              : { status: FAKE_ANSWER.REFUSED, reason: "Not here." },
      ),
  });

  handState({}, managerPageState(landed, developer, agent));

  pushedTranscripts(() => [
    {
      messages: [...TRANSCRIPT],
      cursor: "1:0",
      status: AGENT_STATUS.COMPLETED,
      title: null,
      caughtUp: true,
      context: CONTEXT,
    },
  ]);

  const held = new ManagerPagesHeld();

  let pageTasks = tasksControl({
    shown: true,
    workspace: ACME,
    listedAgents: [agent],
    me: READER.userId,
    onMessageRevealed: onRevealed,
  });

  const history = createMemoryHistory({ initialEntries: [address] });
  const root = createRootRoute();
  const places = createRoute({ getParentRoute: () => root, id: "places" });
  const workspace = createRoute({ getParentRoute: () => places, path: "/$workspace" });

  const agentRoute = createRoute({
    getParentRoute: () => workspace,
    path: "agent/$agentId",
    component: function AgentRouted() {
      const { agentId } = useParams({ from: "/places/$workspace/agent/$agentId" });

      return createElement(AgentRoutePage, { agentId, tasks: pageTasks, held, away });
    },
  });

  const agentIndex = createRoute({ getParentRoute: () => agentRoute, path: "/" });

  const router = createRouter({
    routeTree: root.addChildren([
      places.addChildren([workspace.addChildren([agentRoute.addChildren([agentIndex])])]),
    ]),
    history,
  });

  const container = document.body.appendChild(document.createElement("div"));
  const sidebarButton = document.body.appendChild(document.createElement("button"));
  sidebarButton.textContent = "Release manager";
  const drawn = createRoot(container);
  roots.push(drawn);

  const draw = (state: {
    readonly keptShown: boolean;
    readonly tasksShown: boolean;
    readonly reveal?: MessageReveal | undefined;
  }) => {
    pageTasks = { ...pageTasks, shown: state.tasksShown };

    act(() =>
      drawn.render(
        withQueryClient(
          createElement(
            MessageRevealProvider,
            { value: { reveal: state.reveal, onRevealed } },
            createElement(KeptPane, {
              shown: state.keptShown,
              answering: state.keptShown,
              holding: MANAGER.id,
              children: createElement(
                RoutedExitsProvider,
                null,
                createElement(
                  ShellRoomContext,
                  { value: room },
                  createElement(
                    LinkWorkspaceProvider,
                    { value: ACME.slug },
                    createElement(RouterProvider, { router }),
                  ),
                ),
              ),
            }),
          ),
        ),
      ),
    );
  };

  draw({ keptShown: true, tasksShown: true });
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
  await settleFrames();

  return { container, held, history, sidebarButton, draw };
}

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  holdFrames();
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("leaving a Manager with an open thread and returning focuses the main chat composer, while explicit thread open and asksThread focus the thread composer", async () => {
  const { container, held, sidebarButton, draw } = await mountManagerPage();

  const chatColumn = container.querySelector<HTMLElement>(".agent-page .desktop-task-column");
  expect(chatColumn).not.toBeNull();
  expect(chatColumn?.contains(document.activeElement)).toBe(true);

  act(() => {
    held.of(MANAGER.id).besideThread.setState(() => ROOT_MESSAGE.id);
  });
  await settleQueries();
  await settleFrames();

  const threadPane = container.querySelector<HTMLElement>(".manager-thread-pane");
  expect(threadPane).not.toBeNull();
  expect(threadPane?.contains(document.activeElement)).toBe(true);

  act(() => sidebarButton.focus());
  draw({ keptShown: false, tasksShown: false });
  await settleFrames();

  draw({ keptShown: true, tasksShown: false });
  await settleFrames();
  draw({ keptShown: true, tasksShown: true });
  await settleFrames();

  expect(container.querySelector(".manager-thread-pane")).not.toBeNull();
  expect(chatColumn?.contains(document.activeElement)).toBe(true);
  expect(threadPane?.contains(document.activeElement)).toBe(false);

  const threadEditor = threadPane?.querySelector<HTMLElement>(".composer-editor");
  expect(threadEditor).not.toBeNull();
  act(() => threadEditor?.focus());
  expect(threadPane?.contains(document.activeElement)).toBe(true);

  act(() => sidebarButton.focus());
  draw({ keptShown: false, tasksShown: true });
  await settleFrames();

  draw({ keptShown: true, tasksShown: true });
  await settleFrames();

  expect(chatColumn?.contains(document.activeElement)).toBe(true);
  expect(threadPane?.contains(document.activeElement)).toBe(false);

  act(() => sidebarButton.focus());
  draw({ keptShown: false, tasksShown: false });
  await settleFrames();

  draw({
    keptShown: true,
    tasksShown: true,
    reveal: {
      agentId: MANAGER.id,
      messageId: THREAD_REPLY.id,
      ask: 1,
      thread: true,
    },
  });
  await settleFrames();

  expect(threadPane?.contains(document.activeElement)).toBe(true);
});

test("a Manager's thread opened on a phone leaves its composer unfocused", async () => {
  const { container, held } = await mountManagerPage(
    true,
    undefined,
    false,
    undefined,
    MANAGER,
    SHELL_ROOM.NARROW,
  );

  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );
  act(() => relayout());

  act(() => {
    held.of(MANAGER.id).besideThread.setState(() => ROOT_MESSAGE.id);
  });
  await settleQueries();
  await settleFrames();

  expect(container.querySelector(".manager-thread-pane .composer-editor")).not.toBeNull();
  expect(container.querySelector("[data-alone] .manager-thread-pane")).not.toBeNull();
  expect(document.activeElement).toBe(document.body);
});

test.each([
  {
    whose: "a Chief of Staff's",
    agent: { managerRole: MANAGER_ROLE.CHIEF_OF_STAFF, isPrivate: true },
    people: [],
    tag: "Only you",
  },
  {
    whose: "a private Manager's with one member",
    agent: { isPrivate: true },
    people: ["a"],
    tag: "Only you",
  },
  {
    whose: "a private Manager's with two members",
    agent: { isPrivate: true },
    people: ["a", "b"],
    tag: "2 people",
  },
  {
    whose: "a private Manager's whose members can't be read",
    agent: { isPrivate: true },
    people: [],
    tag: undefined,
    lock: "Limited access",
  },
  { whose: "a public Manager's", agent: {}, people: ["a", "b"], tag: undefined },
])("$whose page header says who has access: $tag $lock", async ({ agent, people, tag, lock }) => {
  const { container } = await mountManagerPage(
    true,
    undefined,
    false,
    undefined,
    { ...MANAGER, ...agent },
    SHELL_ROOM.WIDE,
    undefined,
    people,
  );

  await settleQueries();

  expect(container.querySelector("h1")?.textContent).toContain(MANAGER.title);
  expect(container.querySelector(".ui-badge-label")?.textContent).toBe(tag);
  expect(container.querySelector('[role="img"].private-mark')?.getAttribute("aria-label")).toBe(
    lock,
  );
});

const HOME: TaskHeadBack = { label: "Home", onPress: () => undefined };

const mountOnPhone = (agent: ListedAgent = MANAGER) =>
  mountManagerPage(true, undefined, false, undefined, agent, SHELL_ROOM.NARROW, HOME);

async function press(element: HTMLElement | null | undefined) {
  expect(element).toBeTruthy();
  act(() => element?.click());
  await settleQueries();
  await settleFrames();
}

const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const menuWords = () => menuItems().map((item) => item.textContent?.replace(/[⌘⌥⇧⌃].*$/u, ""));

test.each([
  {
    whose: "a Manager's",
    agent: {},
    words: [
      "Manager settings…",
      "Pin",
      "Usage & Cost",
      "Copy link",
      "Archive",
      "Permanently delete",
    ],
  },
  {
    whose: "a Chief of Staff's",
    agent: { managerRole: MANAGER_ROLE.CHIEF_OF_STAFF },
    words: ["Manager settings…", "Usage & Cost", "Copy link"],
  },
])("on a phone, $whose title opens its menu, and the bar holds no other", async (row) => {
  const { container } = await mountOnPhone({ ...MANAGER, ...row.agent });
  const bar = container.querySelector(".ui-toolbar");

  const names = [...(bar?.querySelectorAll("button") ?? [])].map(
    (button) => button.getAttribute("aria-label") ?? button.textContent,
  );

  expect(names).toEqual(["Home", MANAGER.title, "Details"]);

  const title = container.querySelector<HTMLElement>("h1 button");
  await press(title);

  expect(title?.getAttribute("aria-expanded")).toBe("true");
  expect(menuWords()).toEqual(row.words);

  await press(menuItems().find((item) => item.textContent === "Usage & Cost"));

  expect(document.body.textContent).toContain("Context 42% full");
});

test("off a phone, a Manager's face and name are one button that opens its settings, and its bar holds the actions menu and no gear", async () => {
  const face = { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.BLUE };

  const { container } = await mountManagerPage(true, undefined, false, undefined, {
    ...MANAGER,
    face,
  });

  expect(container.querySelector('[aria-label="Details"]')).toBeNull();
  expect(container.querySelector('[aria-label="Settings"]')).toBeNull();

  await press(container.querySelector<HTMLElement>('[aria-label="Agent actions"]'));

  expect(menuWords()).toEqual([
    "Copy link",
    "Copy transcript",
    "Manager settings…",
    "Archive",
    "Pin",
    "Move to",
    "Permanently delete",
  ]);

  await press(menuItems().find((item) => item.textContent === "Manager settings…"));

  const settings = () => document.querySelector('[role="dialog"]');
  expect(settings()?.textContent).toContain("Manager settings");

  await press(settings()?.querySelector<HTMLElement>('[aria-label="Close"]'));
  await vi.waitFor(() => expect(settings()).toBeNull());

  expect(container.querySelectorAll(".ui-toolbar .ui-manager-face")).toHaveLength(1);
  await press(container.querySelector<HTMLElement>("h1 button .ui-manager-face"));
  expect(settings()?.textContent).toContain(MANAGER.title);
});

test("on a phone, a Manager's Details menu opens its Overview and Inbox as pages that go back to the chat", async () => {
  const { container } = await mountOnPhone();

  const title = () => container.querySelector("h1")?.textContent;

  for (const view of [MANAGER_VIEW.OVERVIEW, MANAGER_VIEW.INBOX]) {
    await press(container.querySelector<HTMLElement>('[aria-label="Details"]'));

    expect(menuWords()).toEqual(["Overview", "Inbox", "Find", "Copy transcript"]);

    await press(menuItems().find((item) => item.textContent === MANAGER_VIEW_WORDS[view]));

    expect(title()).toBe(MANAGER_VIEW_WORDS[view]);

    await press(container.querySelector<HTMLElement>(".ui-toolbar button"));

    expect(title()).toContain(MANAGER.title);
  }
});

test("a Manager's address naming a Mail item opens on its Inbox tab", async () => {
  const { held } = await mountManagerPage(
    true,
    undefined,
    false,
    `/acme/agent/${MANAGER.id}?thread=item-key`,
  );

  expect(held.of(MANAGER.id).view.state).toBe(MANAGER_VIEW.INBOX);
});

test("on a phone, an address naming a Mail item opens the Manager's Inbox, and Back leaves the chat's own address", async () => {
  const { container, history } = await mountManagerPage(
    true,
    undefined,
    false,
    `/acme/agent/${MANAGER.id}?thread=item-key`,
    MANAGER,
    SHELL_ROOM.NARROW,
    { label: "Home", onPress: () => undefined },
  );

  expect(container.querySelector("h1")?.textContent).toBe(MANAGER_VIEW_WORDS[MANAGER_VIEW.INBOX]);

  act(() => container.querySelector<HTMLElement>(".ui-toolbar button")?.click());
  await settleQueries();
  await settleFrames();

  expect(container.querySelector("h1")?.textContent).toContain(MANAGER.title);
  expect(history.location.href).toBe(`/acme/agent/${MANAGER.id}`);
});

test("closing one thread keeps the reveal asked for a message outside it", async () => {
  const revealed: number[] = [];

  const reveal: MessageReveal = {
    agentId: MANAGER.id,
    messageId: OLDER_ROOT.id,
    ask: 1,
    thread: true,
  };

  const page = await mountManagerPage(false, (ask) => revealed.push(ask));
  const shown = () => page.draw({ keptShown: true, tasksShown: true, reveal });
  act(() => page.held.of(MANAGER.id).besideThread.setState(() => ROOT_MESSAGE.id));
  shown();
  await settleFrames();

  const close = page.container.querySelector<HTMLButtonElement>(
    'button[aria-label="Close thread"]',
  );

  expect(close).not.toBeNull();
  act(() => close?.click());
  shown();
  await settleFrames();

  expect(revealed).toEqual([]);
});

test("a thread asked for by a root older than the loaded chat opens once its thread read confirms the root", async () => {
  const reveal: MessageReveal = {
    agentId: MANAGER.id,
    messageId: OLDER_ROOT.id,
    ask: 1,
    thread: true,
  };

  const page = await mountManagerPage();
  const landed = managerPageState(true);

  act(() =>
    writeExperiments(
      {},
      {
        ...landed,
        ...stagedChatReads(
          {
            threads: {
              [MANAGER.id]: {
                [OLDER_ROOT.id]: { rows: { root: OLDER_ROOT, messages: [] }, kept: true },
              },
            },
          },
          stateWith({}, landed),
        ),
      },
    ),
  );

  page.draw({ keptShown: true, tasksShown: true, reveal });
  await settleQueries();
  page.draw({ keptShown: true, tasksShown: true, reveal });
  await settleFrames();

  expect(page.held.of(MANAGER.id).besideThread.state).toBe(OLDER_ROOT.id);
});

test("a thread closed while its asked reveal waits on the chat stays closed once the chat lands", async () => {
  let reveal: MessageReveal | undefined = {
    agentId: MANAGER.id,
    messageId: ROOT_MESSAGE.id,
    ask: 1,
    thread: true,
  };

  const page = await mountManagerPage(false, (ask) => {
    if (reveal?.ask === ask) reveal = undefined;
  });

  const shown = () => page.draw({ keptShown: true, tasksShown: true, reveal });
  act(() => page.held.of(MANAGER.id).besideThread.setState(() => ROOT_MESSAGE.id));
  shown();
  await settleFrames();

  const close = page.container.querySelector<HTMLButtonElement>(
    'button[aria-label="Close thread"]',
  );

  expect(close).not.toBeNull();
  act(() => close?.click());
  shown();
  await settleFrames();

  act(() => writeExperiments({}, managerPageState(true)));
  await settleQueries();
  shown();
  await settleFrames();

  expect(page.held.of(MANAGER.id).besideThread.state).toBeUndefined();
});

test("a chat message asked for from a Manager's Transcript is answered by Messages, never read as gone by the transcript", async () => {
  const answeredOver: boolean[] = [];

  const page = await mountManagerPage(
    true,
    () =>
      answeredOver.push(document.body.textContent?.includes("Reading the release notes.") ?? false),
    true,
  );

  act(() => page.held.of(MANAGER.id).view.setState(() => MANAGER_VIEW.TRANSCRIPT));
  await settleQueries();
  await settleFrames();
  expect(page.container.textContent).toContain("Reading the release notes.");

  page.draw({
    keptShown: true,
    tasksShown: true,
    reveal: { agentId: MANAGER.id, messageId: ROOT_MESSAGE.id, ask: 1 },
  });
  await settleQueries();
  await settleFrames();

  expect(page.held.of(MANAGER.id).view.state).toBe(MANAGER_VIEW.MESSAGES);
  expect(answeredOver).not.toContain(true);
});

test("an Inbox message asked for from a Manager's Transcript opens Messages, though its id is a UUID", async () => {
  const page = await mountManagerPage(true, () => undefined, true);

  act(() => page.held.of(MANAGER.id).view.setState(() => MANAGER_VIEW.TRANSCRIPT));
  await settleQueries();
  await settleFrames();

  page.draw({
    keptShown: true,
    tasksShown: true,
    reveal: { agentId: MANAGER.id, messageId: "5d0e7c3a-91b4-4f26-a8c7-3e6b1d2f4a90", ask: 1 },
  });
  await settleQueries();
  await settleFrames();

  expect(page.held.of(MANAGER.id).view.state).toBe(MANAGER_VIEW.MESSAGES);
});

test("a transcript line asked for from a Manager's Transcript is answered there", async () => {
  const revealed: number[] = [];
  const page = await mountManagerPage(true, () => revealed.push(1), true);

  act(() => page.held.of(MANAGER.id).view.setState(() => MANAGER_VIEW.TRANSCRIPT));
  await settleQueries();
  await settleFrames();

  page.draw({
    keptShown: true,
    tasksShown: true,
    reveal: { agentId: MANAGER.id, messageId: TRANSCRIPT_LINE_ID, ask: 1 },
  });
  await settleQueries();
  await settleFrames();

  expect(page.held.of(MANAGER.id).view.state).toBe(MANAGER_VIEW.TRANSCRIPT);
  expect(revealed).toEqual([1]);
});

test.each([true, false])(
  "a Manager's Transcript tab shows its own transcript, with no message box, only while Developer mode is on (%s)",
  async (developer) => {
    const { container, held } = await mountManagerPage(true, undefined, developer);

    act(() => held.of(MANAGER.id).view.setState(() => MANAGER_VIEW.TRANSCRIPT));
    await settleQueries();
    await settleFrames();

    const tabs = [...container.querySelectorAll("[role='tab']")].map((tab) => tab.textContent);
    const chosen = container.querySelector("[role='tab'][aria-selected='true']")?.textContent;
    const words = container.textContent ?? "";

    expect(tabs.includes(MANAGER_VIEW_WORDS[MANAGER_VIEW.TRANSCRIPT])).toBe(developer);
    expect(chosen).toBe(
      MANAGER_VIEW_WORDS[developer ? MANAGER_VIEW.TRANSCRIPT : MANAGER_VIEW.MESSAGES],
    );
    expect(words.includes("Reading the release notes.")).toBe(developer);
    expect(words.includes(ROOT_MESSAGE.text)).toBe(!developer);
    expect(container.querySelector("[role='tabpanel'] [role='textbox']") === null).toBe(developer);
    expect(
      container.querySelector("[role='tab'] [role='img'][aria-label='Developer']") !== null,
    ).toBe(developer);
  },
);

test("a Manager's thread on its own ends on the Manager's working line, and one beside the chat leaves the line to the chat", async () => {
  const working: ListedAgent = {
    ...MANAGER,
    status: AGENT_STATUS.RUNNING,
    turnId: "turn-working",
    turn: { id: "turn-working", queuedAt: 1_000, status: TURN_STATUS.RUNNING },
  };

  const { container, held } = await mountManagerPage(true, undefined, false, undefined, working);

  const lines = () => container.querySelectorAll("[data-manager-working]");

  const threadLines = () =>
    container.querySelectorAll(".manager-thread-pane [data-manager-working]");

  act(() => held.of(MANAGER.id).besideThread.setState(() => ROOT_MESSAGE.id));
  await settleQueries();
  await settleFrames();

  expect(container.querySelector(".manager-thread-pane")).not.toBeNull();
  expect(lines()).toHaveLength(1);
  expect(threadLines()).toHaveLength(0);

  const expand = container.querySelector<HTMLElement>('[aria-label="Expand thread"]');
  act(() => expand?.click());
  await settleFrames();

  expect(threadLines()).toHaveLength(1);
  expect(threadLines()[0]?.textContent).toContain("is working…");
  expect(threadLines()[0]?.closest(".agent-log-row")?.textContent).toContain(THREAD_REPLY.text);

  act(() => container.querySelector<HTMLElement>('[aria-label="Collapse thread"]')?.click());
  await settleFrames();
  expect(threadLines()).toHaveLength(0);

  act(() => held.of(MANAGER.id).view.setState(() => MANAGER_VIEW.INBOX));
  await settleQueries();
  await settleFrames();
  expect(threadLines()).toHaveLength(1);
});

test("a thread beside its Manager's chat is marked in Slack, linked to the Slack thread its device row names", async () => {
  const slackThreadUrl = "https://slack.com/archives/C0123/p1700000000000100";
  const page = await mountManagerPage();
  const root = { ...ROOT_MESSAGE, slackMirrored: true, slackThreadUrl };

  act(() =>
    writeExperiments(
      {},
      {
        ...managerPageState(true),
        ...stagedChatReads({
          chats: { [MANAGER.id]: { rows: { messages: [] } } },
          threads: {
            [MANAGER.id]: { [root.id]: { rows: { root, messages: [THREAD_REPLY] } } },
          },
        }),
      },
    ),
  );
  act(() => page.held.of(MANAGER.id).besideThread.setState(() => root.id));
  await settleQueries();
  await settleFrames();

  const outsideLogs = [...page.container.querySelectorAll(`a[href="${slackThreadUrl}"]`)].filter(
    (link) => link.closest("[role='log']") === null,
  );

  expect(outsideLogs).toHaveLength(1);
});

test("Edit instructions at the top of a Manager's chat opens the Manager's settings", async () => {
  const { container } = await mountManagerPage();
  const log = container.querySelector("[role='log']");

  act(() => {
    log?.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, bubbles: true }));
  });
  await settleQueries();
  await settleFrames();

  const edit = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === MANAGER_CHAT_INTRO.EDIT,
  );

  act(() => edit?.click());
  await settleFrames();

  const dialog = document.querySelector('[role="dialog"]');

  expect(dialog?.textContent).toContain(MANAGER.title);
});

test("Call pressed on a Manager's Inbox tab leaves the reader on Inbox", async () => {
  const { container, held } = await mountManagerPage();
  act(() => held.of(MANAGER.id).view.setState(() => MANAGER_VIEW.INBOX));
  await settleFrames();

  act(() => container.querySelector<HTMLElement>('button[aria-label="Call"]')?.click());
  await settleFrames();

  expect(held.of(MANAGER.id).view.state).toBe(MANAGER_VIEW.INBOX);
});

test("a manager's chosen background draws behind its chat alone, only with the flag on", async () => {
  const background = { kind: MANAGER_BACKGROUND_KIND.AURORA };

  const mounted = await mountManagerPage(true, undefined, false, undefined, {
    ...MANAGER,
    background,
  });

  const drawn = () => mounted.container.querySelector<HTMLElement>(".manager-chat-background");

  expect(drawn()).toBeNull();

  let stop = () => {};

  act(() => {
    stop = installFlagClient(fixtureFlagClient([FEATURE_FLAG.MANAGER_CHAT_BACKGROUNDS]));
  });
  expect(drawn()?.dataset.kind).toBe(MANAGER_BACKGROUND_KIND.AURORA);

  act(() => mounted.held.of(MANAGER.id).view.setState(() => MANAGER_VIEW.OVERVIEW));
  await settleQueries();
  expect(drawn()).toBeNull();

  act(() => stop());
});

test("a manager's photo draws behind its chat, masked from session replay", async () => {
  onTestFinished(installFlagClient(fixtureFlagClient([FEATURE_FLAG.MANAGER_CHAT_BACKGROUNDS])));
  const light = "0197f3a0-0000-7000-8000-00000000000e";

  const { container } = await mountManagerPage(true, undefined, false, undefined, {
    ...MANAGER,
    background: {
      kind: MANAGER_BACKGROUND_KIND.PHOTO,
      dark: "0197f3a0-0000-7000-8000-00000000000d",
      light,
    },
  });

  await vi.waitFor(() =>
    expect(
      container.querySelector(".manager-chat-background .ph-mask img")?.getAttribute("src"),
    ).toBe(`data:image/webp;base64,${light}`),
  );
});

test("with the sidebar flag on, a manager's page trades its view tabs for one sidebar that holds its tabs and its thread", async () => {
  onTestFinished(installFlagClient(fixtureFlagClient([FEATURE_FLAG.MANAGER_SIDEBAR])));
  onTestFinished(() => window.localStorage.clear());
  const { container, held } = await mountManagerPage(true, undefined, true);

  const sidebar = () => container.querySelector<HTMLElement>(".manager-sidebar");
  const tabs = () => [...(sidebar()?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
  const words = () => tabs().map((tab) => tab.textContent);

  const chosen = () =>
    tabs().find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent;

  expect(container.querySelector(`[aria-label="${MANAGER_VIEW_WORDS.LABEL}"]`)).toBeNull();
  expect(sidebar()).toBeNull();

  await press(container.querySelector<HTMLElement>('[aria-label="Show panel"]'));
  expect(words()).toEqual(["Overview", "Inbox", "Automations", "Settings"]);
  expect(sidebar()?.textContent).toContain(MANAGER.title);

  await press(tabs().find((tab) => tab.textContent === "Automations"));
  expect(chosen()).toBe("Automations");

  await press(
    container.querySelector<HTMLElement>(
      '.desktop-task-column [aria-label^="1 reply"], .desktop-task-column [aria-label="Reply in thread"]',
    ),
  );
  expect(chosen()).toBe("Thread");
  expect(container.querySelectorAll(".manager-thread-pane")).toHaveLength(1);
  expect(sidebar()?.querySelector(".manager-thread-pane")).not.toBeNull();

  await press(sidebar()?.querySelector<HTMLElement>('[aria-label="Close Thread"]'));
  expect(chosen()).toBe("Automations");
  expect(container.querySelector(".manager-thread-pane")).toBeNull();

  act(() => held.of(MANAGER.id).view.setState(() => MANAGER_VIEW.INBOX));
  await settleFrames();
  expect(chosen()).toBe("Inbox");
  expect(container.querySelector(".desktop-task-column")).not.toBeNull();

  await press(container.querySelector<HTMLElement>('[aria-label="Agent actions"]'));
  await press(menuItems().find((item) => item.textContent === "Transcript"));
  expect(held.of(MANAGER.id).view.state).toBe(MANAGER_VIEW.TRANSCRIPT);

  await press(container.querySelector<HTMLElement>('.agent-page [aria-label="Messages"]'));
  expect(held.of(MANAGER.id).view.state).toBe(MANAGER_VIEW.MESSAGES);

  await press(container.querySelector<HTMLElement>('[aria-label="Hide panel"]'));
  expect(sidebar()).toBeNull();
});

function openAsk(id: string, title: string, closed = false): InboxItem {
  return {
    id,
    agentId: MANAGER.id,
    key: id,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: !closed,
    waitsOn: READER,
    status: closed ? INBOX_STATUS.CLOSED : INBOX_STATUS.OPEN,
    thread: [
      {
        id: `message-${id}`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: title,
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Ship it" }, { label: "Hold it" }],
          status: closed ? INBOX_ASK_STATUS.WITHDRAWN : INBOX_ASK_STATUS.OPEN,
        },
        createdAt: 1_000,
      },
    ],
    postedAt: 1_000,
    updatedAt: 2_000,
  };
}

test("the sidebar's Inbox tab counts the open asks it shows, and says only No open asks once the last is dismissed", async () => {
  onTestFinished(installFlagClient(fixtureFlagClient([FEATURE_FLAG.MANAGER_SIDEBAR])));
  onTestFinished(() => window.localStorage.clear());
  const closed = new Set<string>();

  const lay = (asks: readonly (typeof ASKS)[number][] = ASKS) =>
    layAppState(() => ({
      ...stagedChatReads({ readerThreads: { [READER.userId]: { rows: { threads: [] } } } }),
      [LIVE_READ.INBOX_ITEMS]: {
        rows: {
          [INBOX_SCOPE_KIND.TASK]: {},
          agents: {
            [MANAGER.id]: asks.map(({ id, title }) => openAsk(id, title, closed.has(id))),
          },
        },
        kept: true,
      },
    }));

  const { container } = await mountManagerPage();

  Object.assign(fakeActPortCalls(), {
    [ACT_KIND.AGENTS_INBOX_READ_STATE]: async ({
      itemId,
      unread,
    }: {
      itemId: string;
      unread: boolean;
    }) => ({ id: itemId, unread }),
    [ACT_KIND.AGENTS_INBOX_CLOSE]: async ({ itemId }: { itemId: string }) => {
      closed.add(itemId);
      await lay();

      return { item: openAsk(itemId, "", true), taken: true };
    },
  });

  const sidebar = () => container.querySelector<HTMLElement>(".manager-sidebar");
  const tab = () => sidebar()?.querySelector<HTMLElement>('[role="tab"][id$="tab-inbox"]');
  const body = () => sidebar()?.querySelector<HTMLElement>('section[aria-label="Focus"]');

  const dismiss = async () => {
    await press(
      [...(body()?.querySelectorAll<HTMLElement>("button") ?? [])].find(
        (each) => each.textContent === "Dismiss ask",
      ),
    );
    await settleQueries();
    await settleFrames();
  };

  await press(container.querySelector<HTMLElement>('[aria-label="Show panel"]'));
  await press(tab());
  await lay([]);
  await settleFrames();
  expect([tab()?.textContent, body()?.textContent]).toEqual(["Inbox", "No open asks"]);

  await lay();
  await settleQueries();
  await settleFrames();
  expect(tab()?.textContent).toBe("Inbox 2");
  expect(body()?.textContent).toContain("1 of 2");

  await dismiss();
  await vi.waitFor(() => expect(tab()?.textContent).toBe("Inbox 1"));
  expect(body()?.textContent).toContain("1 of 1");

  await dismiss();
  await vi.waitFor(() => expect(tab()?.textContent).toBe("Inbox"));
  expect(body()?.textContent).toBe("No open asks");
});
