// @vitest-environment jsdom

/**
 * desktop-agent-page.test.ts -- an agent on no task's own page: the line over its box counts the threads it posted that wait on the reader, read from the account's feed, and opens the Inbox on the oldest of them; a `/` in its box lists the skills of its own repository; ⌘F finds in its conversation; its box offers Talk; a Manager's Settings stands as a button beside its ⋯, which no longer lists it; a Manager the list holds draws from its row before the list says it is drawn, never read by its id; its Settings draws People on the workspace its row names while its own read fails, and its followers stand through a refused refresh unless the Manager is gone; a page its words link opens in the panel beside it; a Manager's Inbox tab lists its threads as the window's Inbox's view chooses, and with the Inbox feed on counts the cards it lists that need the reader; a Manager's page on a phone stands on its chat with its threads; and a Manager's page come back to stands on the tab and thread it was left on, or on its chat alone where that thread is gone, a link to a reply still landing in its thread, its chat scrolled where it was left, and its chat's box taking the caret over a thread that stood again; and its read the network cut off says so in place and opens no issue. Synthetic throughout.
 */

import assert from "node:assert/strict";
import { AGENT_FOLLOWER_FAILURE, MANAGER_PEOPLE_WORDS } from "@repo/features/agent-followers-view";
import {
  AGENT_CALL_FAILURE,
  type AgentInboxMessagedView,
  type AgentInboxMessageParams,
  INBOX_SCOPE_KIND,
} from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_RUNTIME,
  AGENT_STATUS,
  type ListedAgent,
} from "@repo/features/agent-wire";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { EVERYONES, INBOX_SHOW } from "@repo/features/inbox-list-model";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { ManagerFace } from "@repo/features/manager-face";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { TASK_SKILL_SOURCE } from "@repo/features/task-wire";
import { IDLE_TASKS_VIEW, type TasksSkillsParams } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { experimentsOn } from "@repo/settings/testing";
import { holdFrames, settleFrames } from "@repo/ui/testing/frames";
import { relayout } from "@repo/ui/testing/resize-observer";
import { MESSAGE_ROLE } from "@repo/wire";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { Effect } from "effect";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { appBridge } from "../app-bridge.js";
import { runAppCommand } from "../app-commands.js";
import { installShownFailureReporter } from "../failure-report.js";
import { RoutedExitsProvider } from "../places/routed-exits.js";
import { type MessageReveal, MessageRevealProvider } from "../tasks/message-links.js";
import { useSidePanel } from "../tasks/use-side-panel.js";
import {
  type AnyAct,
  FAKE_ANSWER,
  type FakeActAnswer,
  fakeActs,
  fakeActsAnswer,
} from "../testing/app-bridge.js";
import { handHostReads, handInboxItems, handState, holdPages } from "../testing/app-state.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  typeInComposer,
} from "../testing/composer.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { ACME, menuItem, READER, SHOW_KEY, TEAMMATE, WHOSE_KEY } from "../testing/desktop-inbox.js";
import { overListedTasks } from "../testing/desktop-sidebar.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import {
  agentsControl,
  pushedTranscripts,
  taskAgentsOf,
  tasksControl,
} from "../testing/tasks-control.js";
import { AgentRoutePage } from "./desktop-agent-page.js";
import { ManagerPagesHeld } from "./manager-page-held.js";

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
};

/** An open decide from the Manager, posted at `at`. */
function ask(id: string, title: string, at: number): InboxItem {
  return {
    id,
    agentId: MANAGER.id,
    key: id,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    thread: [
      {
        id: `m${id.slice(1)}`,
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        text: "Which one?",
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Yes" }, { label: "No" }],
          status: INBOX_ASK_STATUS.OPEN,
        },
        createdAt: at,
      },
    ],
    postedAt: at,
    updatedAt: at,
  };
}

const OLDER = ask("7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d01", "Cut the release?", 10);
const NEWER = ask("7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d02", "Ship the notes?", 20);

const roots: Root[] = [];

/**
 * A router holding the agent's own address, the Inbox's item, and a task's
 * page beneath the window's pathless places, as the panel's names them, over
 * `history`, the agent's page drawn where its address stands under `tasks`
 * as `Page` draws it. Note that the
 * panel's own routes draw the whole window, which this page needs none of.
 */
function agentRouter(
  history: ReturnType<typeof createMemoryHistory>,
  tasks: ReturnType<typeof tasksControl>,
  Page: () => React.ReactNode,
) {
  const root = createRootRoute();
  const places = createRoute({ getParentRoute: () => root, id: "places" });
  const workspace = createRoute({ getParentRoute: () => places, path: "/$workspace" });

  const agent = createRoute({
    getParentRoute: () => workspace,
    path: "agent/$agentId",
    component: () => overListedTasks(tasks, createElement(Page)),
  });

  const inbox = createRoute({ getParentRoute: () => workspace, path: "inbox/$itemId" });
  const page = createRoute({ getParentRoute: () => workspace, path: "task/$taskId/page/$pageId" });

  return createRouter({
    routeTree: root.addChildren([
      places.addChildren([workspace.addChildren([agent, inbox, page])]),
    ]),
    history,
  });
}

/** The agent's page drawn where `history` stands, under `tasks`, once its reads settle: the element it is drawn in. */
async function mountAgentPage(
  history: ReturnType<typeof createMemoryHistory>,
  tasks: ReturnType<typeof tasksControl>,
  Page?: () => React.ReactNode,
): Promise<HTMLElement> {
  const held = new ManagerPagesHeld();
  const Drawn = Page ?? (() => createElement(AgentRoutePage, { tasks, held }));
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          RoutedExitsProvider,
          null,
          createElement(RouterProvider, { router: agentRouter(history, tasks, Drawn) }),
        ),
      ),
    ),
  );
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  return container;
}

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

test("an agent on no task docks the threads it posted over its box, counted from the account's feed, and the dock opens the Inbox on the oldest waiting", async () => {
  handInboxItems({
    rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: [NEWER, OLDER] } },
  });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [MANAGER] });
  const container = await mountAgentPage(history, tasks);

  const dock =
    container.querySelector<HTMLElement>(".agent-threads-dock") ??
    assert.fail("the agent's box docks its threads");

  assert.match(
    dock.textContent ?? "",
    /Inbox\s*2/u,
    "it counts both threads waiting on the reader",
  );

  const press =
    dock.querySelector<HTMLElement>("[role='button'], button") ?? assert.fail("the dock presses");

  act(() => press.click());
  await settleQueries();
  assert.equal(history.location.pathname, `/acme/inbox/${OLDER.id}`);
});

test("a / in an agent on no task's box lists the skills of its own workspace and repository", async () => {
  handState({});
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const asked: TasksSkillsParams[] = [];
  const previous = fakeActsAnswer();
  fakeActs({
    ...appBridge(),
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind !== ACT_KIND.TASKS_SKILLS) return previous(request);
      asked.push(request.payload);

      const release = {
        name: "release",
        description: "Use to cut a release.",
        source: TASK_SKILL_SOURCE.REPOSITORY,
        path: ".agents/skills/release/SKILL.md",
      };

      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value: { skills: { repository: "acme/relay", branch: "main", skills: [release] } },
      });
    },
  });
  const manager = { ...MANAGER, repository: "acme/relay", runtime: AGENT_RUNTIME.CLAUDE_CODE };
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const container = await mountAgentPage(history, tasks);

  typeInComposer(container, "/");
  await settleQueries();

  const options = [...document.querySelectorAll('[role="listbox"] [role="option"]')].map(
    (row) => row.textContent ?? "",
  );

  assert.ok(
    options.some((row) => row.includes("release")),
    "it lists the repository's skill",
  );
  assert.deepEqual(asked, [{ workspaceId: ACME.id, repository: "acme/relay" }]);
});

test("⌘F on an agent on no task's page opens the find bar over its conversation", async () => {
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [MANAGER] });
  const container = await mountAgentPage(history, tasks);

  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.FIND), "the page offers find");
  });

  assert.ok(
    container.querySelector('.agent-page .find-scope > .find-bar input[aria-label="Find"]'),
    "the find bar stands over the agent's column",
  );
});

test("an agent on no task's box offers Talk, as an agent's tab on a task does", async () => {
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [MANAGER] });
  const container = await mountAgentPage(history, tasks);

  assert.ok(
    container.querySelector('.agent-composer [aria-label="Talk"]'),
    "the box offers a call into the agent",
  );
});

test("a Manager's page stands Settings as a button beside its ⋯, which opens its card, and its ⋯ no longer lists it", async () => {
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const manager = { ...MANAGER, kind: AGENT_KIND.MANAGER };
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const container = await mountAgentPage(history, tasks);

  const more =
    container.querySelector<HTMLElement>('button[aria-label="Agent actions"]') ??
    assert.fail("the head stands its ⋯");

  act(() => more.click());

  const items = [...document.querySelectorAll('[role="menuitem"]')].map(
    (item) => item.textContent ?? "",
  );

  assert.ok(items.length > 0, "the ⋯ opens its menu");
  assert.ok(!items.some((item) => item.includes("Settings")), "the ⋯ leaves Settings out");
  act(() => more.click());

  const settings =
    container.querySelector<HTMLElement>('button[aria-label="Settings"]') ??
    assert.fail("the head stands a Settings button");

  act(() => settings.click());
  await settleQueries();
  assert.ok(document.querySelector('[role="dialog"]'), "Settings opens the Manager's card");
});

/** Answers the Manager's own read and its followers' through `page` and `followers`, every other act as the test answered it before. */
function answerManagerReads(
  page: () => Promise<FakeActAnswer>,
  followers: () => Promise<FakeActAnswer>,
): void {
  const previous = fakeActsAnswer();
  fakeActs({
    ...appBridge(),
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind === ACT_KIND.AGENTS_PAGE) return page();

      return request.kind === ACT_KIND.AGENTS_FOLLOWERS ? followers() : previous(request);
    },
  });
}

/** The Manager's page standing over its row the list holds, its Settings opened on People: the element the page is drawn in. */
async function managerPeople(): Promise<HTMLElement> {
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const manager = { ...MANAGER, kind: AGENT_KIND.MANAGER };
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const container = await mountAgentPage(history, tasks);

  act(() =>
    (
      container.querySelector<HTMLElement>('button[aria-label="Settings"]') ??
      assert.fail("the head stands a Settings button")
    ).click(),
  );
  await settleQueries();
  chooseSettingsSection("People");

  return container;
}

/** Chooses the section of the open Settings card named `title`. */
function chooseSettingsSection(title: string): void {
  const dialog = document.querySelector('[role="dialog"]') ?? assert.fail("Settings stands open");

  const item =
    [...dialog.querySelectorAll<HTMLElement>("button")].find(
      (button) => button.textContent?.trim() === title,
    ) ?? assert.fail(`Settings lists ${title}`);

  act(() => item.click());
}

/** What the open Settings card says. */
function settingsWords(): string {
  return document.querySelector('[role="dialog"]')?.textContent ?? "";
}

/** The Manager's followers as the service answers them: the reader alone, its owner. */
const FOLLOWERS: FakeActAnswer = {
  status: FAKE_ANSWER.DONE,
  value: {
    agentId: MANAGER.id,
    followers: [{ userId: READER.userId, owner: true, machines: true }],
  },
};

test("a Manager the list holds draws its own page from its row before the list says it is drawn, asking the service nothing of it", async () => {
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  let asked = 0;
  answerManagerReads(
    () => {
      asked += 1;

      return new Promise(() => undefined);
    },
    () => Promise.resolve(FOLLOWERS),
  );
  const manager = { ...MANAGER, kind: AGENT_KIND.MANAGER };
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });

  const tasks = tasksControl({
    shown: true,
    workspace: ACME,
    listedAgents: [manager],
    agentsCarried: false,
  });

  const container = await mountAgentPage(history, tasks);

  assert.ok(container.textContent?.includes(MANAGER.title ?? ""), "the Manager's own page stands");
  assert.equal(asked, 0, "the Manager is not read by its id");
});

test("a Manager's Settings draws People on the workspace its row names while the Manager's own read fails", async () => {
  answerManagerReads(
    () =>
      Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value: { failure: AGENT_CALL_FAILURE.UNANSWERED },
      }),
    () => Promise.resolve(FOLLOWERS),
  );
  await managerPeople();
  await settleQueries();

  assert.ok(settingsWords().includes(MANAGER_PEOPLE_WORDS.ADD), "People lists the followers");
  assert.ok(!settingsWords().includes("could not be read"), "and says nothing failed");
});

test.each([
  { failure: AGENT_FOLLOWER_FAILURE.UNANSWERED, stand: true },
  { failure: AGENT_FOLLOWER_FAILURE.NOT_FOUND, stand: false },
])(
  "a Manager's followers read once, then refused $failure, stand only while the Manager is not gone",
  async ({ failure, stand }) => {
    let refused = false;
    answerManagerReads(
      () => new Promise(() => undefined),
      () => Promise.resolve(refused ? { status: FAKE_ANSWER.DONE, value: { failure } } : FOLLOWERS),
    );
    await managerPeople();
    await settleQueries();
    assert.ok(settingsWords().includes(MANAGER_PEOPLE_WORDS.ADD), "People lists the followers");

    refused = true;
    chooseSettingsSection("General");
    chooseSettingsSection("People");
    await settleQueries();

    assert.equal(settingsWords().includes(MANAGER_PEOPLE_WORDS.ADD), stand, "the followers stand");
    assert.equal(settingsWords().includes(MANAGER_PEOPLE_WORDS.UNREAD), !stand, "the read failed");
  },
);

test("a Manager's ⋯ Change face opens its name's field with the face's picker in the bar's lead, whose colors end nothing, and a face picked there is changed with the focus back in the name", async () => {
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const faced: { agentId: string; face: ManagerFace }[] = [];

  const manager: ListedAgent = {
    ...MANAGER,
    kind: AGENT_KIND.MANAGER,
    face: { character: "ghost", color: "yellow" },
  };

  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });

  const tasks = tasksControl({
    shown: true,
    workspace: ACME,
    listedAgents: [manager],
    agents: taskAgentsOf(
      agentsControl({
        onFace: (agentId, face) => {
          faced.push({ agentId, face });

          return Promise.resolve({ agent: { ...manager, face } });
        },
      }),
    ),
  });

  const container = await mountAgentPage(history, tasks);

  const more =
    container.querySelector<HTMLElement>('button[aria-label="Agent actions"]') ??
    assert.fail("the head stands its ⋯");

  act(() => more.click());

  const change =
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
      item.textContent?.startsWith("Change face"),
    ) ?? assert.fail("the ⋯ offers Change face");

  await act(async () => change.click());
  const field = () => container.querySelector<HTMLInputElement>('input[aria-label="Agent name"]');

  assert.ok(field(), "the title is its field");

  const cat =
    document.querySelector<HTMLButtonElement>('button[aria-label="Cat"]') ??
    assert.fail("the face's picker stands open beside the name");

  await act(async () => cat.click());

  const purple =
    document.querySelector<HTMLButtonElement>('.ui-icon-picker-flyout [aria-label="Purple"]') ??
    assert.fail("the cat floats its colors");

  assert.ok(field(), "the colors floating end nothing");
  await act(async () => purple.click());
  await vi.waitFor(() =>
    assert.deepEqual(faced, [{ agentId: MANAGER.id, face: { character: "cat", color: "purple" } }]),
  );
  await vi.waitFor(() =>
    assert.equal(document.activeElement, field(), "the name takes the focus back"),
  );
});

test("a page a Manager's words link opens in the panel beside its chat, read on its task, as a task's page opens one, the Manager's page still standing", async () => {
  const taskId = "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d";
  const pageId = "3c4d5e6f-0000-4000-8000-000000000001";
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    {
      messages: [
        {
          id: "answer",
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [
            {
              type: "text",
              text: `The numbers are on [@Invite funnel](https://vespin.dev/acme/task/${taskId}/page/${pageId}).`,
            },
          ],
        },
      ],
      cursor: "1:0",
      status: AGENT_STATUS.COMPLETED,
      title: null,
    },
  ]);
  // The page's task holds it, as the host lays a task's pages once the panel holds them.
  holdPages(handHostReads({}).deliverPages, (place) => ({
    rows:
      place.taskId === taskId ? [{ id: pageId, title: "Invite funnel", version: 1, at: 1 }] : [],
  }));
  const at = `/acme/agent/${MANAGER.id}`;
  const history = createMemoryHistory({ initialEntries: [at] });
  const listed = tasksControl({ shown: true, workspace: ACME, listedAgents: [MANAGER] });
  const held = new ManagerPagesHeld();

  // The window's own panel, held at the Manager's stop and standing for no task, as the window holds it on its page (`use-tasks-tab.ts`).
  function Paneled() {
    const sidePanel = useSidePanel(undefined, {
      id: undefined,
      holds: {},
      bare: true,
      stop: MANAGER.id,
    });

    return createElement(AgentRoutePage, { tasks: { ...listed, sidePanel }, held });
  }

  const container = await mountAgentPage(history, listed, Paneled);

  const chip =
    container.querySelector<HTMLElement>(".agent-page [data-mention-ref]") ??
    assert.fail("the Manager's words name the page");

  act(() => chip.click());
  await settleQueries();

  const tabs = [...container.querySelectorAll('aside[aria-label="Panel"] [role="tab"]')];
  assert.deepEqual(
    tabs.map((tab) => [tab.textContent, tab.getAttribute("aria-selected")]),
    [["Invite funnel", "true"]],
    "the page stands in the panel beside the chat",
  );
  assert.equal(history.location.pathname, at, "the Manager's page still stands");
});

test("a Manager's Inbox tab counts its open threads, and the dock over its box opens that tab on the oldest waiting rather than the window's Inbox", async () => {
  handInboxItems({
    rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: [NEWER, OLDER] } },
  });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const manager: ListedAgent = { ...MANAGER, kind: AGENT_KIND.MANAGER };
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const container = await mountAgentPage(history, tasks);

  const inboxTab =
    [...container.querySelectorAll<HTMLElement>("[role='tab']")].find((tab) =>
      /^Inbox/u.test(tab.textContent ?? ""),
    ) ?? assert.fail("a Manager's page offers an Inbox tab");

  assert.match(inboxTab.textContent ?? "", /Inbox\s*2/u, "it counts both open threads");

  const press =
    container.querySelector<HTMLElement>(
      ".agent-threads-dock [role='button'], .agent-threads-dock button",
    ) ?? assert.fail("the Manager's box docks its threads");

  act(() => press.click());
  await settleQueries();
  assert.equal(history.location.pathname, `/acme/agent/${MANAGER.id}`, "the page stands");
  assert.equal(inboxTab.getAttribute("aria-selected"), "true", "the Inbox tab is chosen");
  assert.ok(
    [...container.querySelectorAll("h2")].some((heading) => heading.textContent === OLDER.title),
    "the oldest waiting thread is shown",
  );
});

test("with the Inbox feed on, a Manager's Inbox tab counts the cards it lists that need the reader, not a teammate's ask it does not list", async () => {
  handState(experimentsOn(EXPERIMENT.INBOX_FEED));
  handInboxItems({
    rows: {
      [INBOX_SCOPE_KIND.TASK]: {},
      agents: {
        [MANAGER.id]: [
          { ...NEWER, waitsOn: READER },
          { ...OLDER, waitsOn: TEAMMATE },
        ],
      },
    },
  });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const manager: ListedAgent = { ...MANAGER, kind: AGENT_KIND.MANAGER };
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });

  const tasks = tasksControl({
    shown: true,
    me: READER.userId,
    workspace: ACME,
    listedAgents: [manager],
  });

  const container = await mountAgentPage(history, tasks);

  const inboxTab =
    [...container.querySelectorAll<HTMLElement>("[role='tab']")].find((tab) =>
      /^Inbox/u.test(tab.textContent ?? ""),
    ) ?? assert.fail("a Manager's page offers an Inbox tab");

  assert.equal(inboxTab.textContent, "Inbox1", "it counts the reader's ask alone");
  act(() => inboxTab.click());
  await settleQueries();

  const cards = [...container.querySelectorAll(".ui-feed-card-place")];
  assert.equal(cards.length, 1, "the tab lists the one card it counts");
});

/** A Manager's chat message, said by the Manager, in the thread of `threadRoot` where one is named. */
function said(
  id: string,
  seq: number,
  text: string,
  threadRoot: string | null,
): ManagerChatLiveMessage {
  return {
    id,
    seq,
    clientKey: `key-${id}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text,
    attachments: [],
    threadRoot,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq * 1_000,
    editedAt: null,
  };
}

/** A Manager whose chat holds one message with one reply in its thread, newest first, as the service pages it. */
function managerWithThread(): ListedAgent {
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const manager: ListedAgent = { ...MANAGER, kind: AGENT_KIND.MANAGER };
  handState(
    {},
    {
      tasks: IDLE_TASKS_VIEW,
      [LIVE_READ.MANAGER_CHAT]: {
        [manager.id]: {
          rows: {
            messages: [
              said("reply", 2, "The web app's.", "first"),
              said("first", 1, "On it.", null),
            ],
            sending: [],
          },
        },
      },
    },
  );

  return manager;
}

test("a Manager's page on a phone stands on its chat, a message's thread summed under it, with no row of views, where its transcript stood", async () => {
  const manager = managerWithThread();
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const held = new ManagerPagesHeld();

  const container = await mountAgentPage(history, tasks, () =>
    createElement(AgentRoutePage, { tasks, held, away: { label: "Home", onPress: () => {} } }),
  );

  const page = container.querySelector(".agent-page") ?? assert.fail("the Manager's page stands");
  assert.match(page.textContent ?? "", /On it\./u, "the chat's message stands");
  assert.match(page.textContent ?? "", /1 reply/u, "its thread's reply is summed under it");
  assert.equal(page.querySelector("[role='tablist']"), null, "no row of views stands");
});

test("a Manager's chat says Asked you after the summary of a thread whose ask waits on the reader, and nothing after a plain thread's", async () => {
  const reader = { userId: "user-reader", name: "Dana Reyes" };

  const asking = {
    ...ask("7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d05", "Cut it?", 10),
    key: "c3d4e5f6",
    waitsOn: reader,
  };

  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const manager: ListedAgent = { ...MANAGER, kind: AGENT_KIND.MANAGER };

  handState(
    {},
    {
      tasks: IDLE_TASKS_VIEW,
      [LIVE_READ.MANAGER_CHAT]: {
        [manager.id]: {
          rows: {
            messages: [
              said(asking.key, 4, "Tagging now?", "b2c3d4e5"),
              said("b2c3d4e5", 3, "Cut the release?", null),
              said("reply", 2, "The web app's.", "first"),
              said("first", 1, "On it.", null),
            ],
            sending: [],
          },
        },
      },
    },
  );

  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: [asking] } } });
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });

  const tasks = tasksControl({
    shown: true,
    workspace: ACME,
    listedAgents: [manager],
    me: reader.userId,
  });

  const container = await mountAgentPage(history, tasks);

  // Each thread's summary, and the mark inside its bar where one stands.
  const summaries = [...container.querySelectorAll(".ui-thread-replies")].map((summary) => [
    summary.querySelector(".ui-thread-replies-count")?.textContent ?? null,
    summary.querySelector(".ui-meta-reason")?.textContent ?? null,
  ]);

  assert.deepEqual(summaries, [
    ["1 reply", null],
    ["1 reply", "·Asked you"],
  ]);
});

test("a Manager's chat sums an answer given in the Inbox among its thread's replies, as the thread lays it, and dates its last reply by it", async () => {
  const reader = { userId: "user-reader", name: "Dana Reyes" };
  const opened = ask("7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d06", "Ship it?", 1_500);
  const [asked] = opened.thread ?? [];

  // The Manager asked on the thread's root, and the reader answered in the Inbox.
  const answered: InboxItem = {
    ...opened,
    key: "a1b2c3d4",
    status: INBOX_STATUS.ANSWERED,
    thread: [
      {
        ...(asked ?? assert.fail("the ask")),
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Yes" }, { label: "No" }],
          status: INBOX_ASK_STATUS.ANSWERED,
        },
      },
      {
        id: "answer-1",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: reader,
        text: "",
        answers: { ask: asked?.id ?? "", reply: INBOX_REPLY.CHOSE, choices: ["Yes"] },
        createdAt: 2_500,
      },
    ],
  };

  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const manager: ListedAgent = { ...MANAGER, kind: AGENT_KIND.MANAGER };

  handState(
    {},
    {
      tasks: IDLE_TASKS_VIEW,
      [LIVE_READ.MANAGER_CHAT]: {
        [manager.id]: {
          rows: {
            messages: [
              said("e5f6a7b8", 2, "The web app's.", "a1b2c3d4"),
              said("a1b2c3d4", 1, "On it.", null),
            ],
            sending: [],
          },
        },
      },
    },
  );

  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: [answered] } } });
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });

  const tasks = tasksControl({
    shown: true,
    workspace: ACME,
    listedAgents: [manager],
    me: reader.userId,
  });

  const container = await mountAgentPage(history, tasks);

  assert.deepEqual(
    [...container.querySelectorAll(".ui-thread-replies-count")].map((count) => count.textContent),
    ["2 replies"],
  );
  // The answer came after the chat's reply, so the bar's last reply is the answer's.
  assert.equal(
    container.querySelector(".ui-thread-replies-last time")?.getAttribute("dateTime"),
    new Date(2_500).toISOString(),
  );
});

test("a reader's reply on its way, under an answer given in the Inbox that their own reply stood before, stands under their own name", async () => {
  const reader = { userId: "user-reader", name: "Dana Reyes" };
  const teammate = { userId: "user-teammate", name: "Charles Pan" };
  const opened = ask("7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d07", "Ship it?", 1_500);
  const [asked] = opened.thread ?? [];

  // The Manager asked on the thread's root; the reader replied, then a teammate answered in the Inbox.
  const answered: InboxItem = {
    ...opened,
    key: "a1b2c3d4",
    status: INBOX_STATUS.ANSWERED,
    thread: [
      {
        ...(asked ?? assert.fail("the ask")),
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Yes" }, { label: "No" }],
          status: INBOX_ASK_STATUS.ANSWERED,
        },
      },
      {
        id: "answer-2",
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        member: teammate,
        text: "",
        answers: { ask: asked?.id ?? "", reply: INBOX_REPLY.CHOSE, choices: ["Yes"] },
        createdAt: 2_500,
      },
    ],
  };

  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  const manager: ListedAgent = { ...MANAGER, kind: AGENT_KIND.MANAGER };

  const own: ManagerChatLiveMessage = {
    ...said("c3d4e5f6", 2, "Which repo?", "a1b2c3d4"),
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: reader.userId,
    authorName: reader.name,
  };

  handState(
    {},
    {
      tasks: IDLE_TASKS_VIEW,
      [LIVE_READ.MANAGER_CHAT]: {
        [manager.id]: {
          rows: {
            messages: [own, said("a1b2c3d4", 1, "On it.", null)],
            sending: [
              {
                clientKey: "c4d1e7a2-5b3f-4e9a-8c60-1f2e3d4c5b6b",
                text: "And the nightly?",
                attachments: [],
                sentAt: 2_800,
                sentBy: reader.userId,
                threadRoot: "a1b2c3d4",
              },
            ],
          },
        },
      },
    },
  );

  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: [answered] } } });
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });

  const tasks = tasksControl({
    shown: true,
    workspace: ACME,
    listedAgents: [manager],
    me: reader.userId,
  });

  const container = await mountAgentPage(history, tasks);

  const summary =
    [...container.querySelectorAll<HTMLElement>("button")].find((button) =>
      /2 replies/u.test(button.textContent ?? ""),
    ) ?? assert.fail("the message sums its thread");

  act(() => summary.click());
  await settleQueries();

  const thread = threadShown(container) ?? assert.fail("the thread stands in the page");
  const rows = [...thread.querySelectorAll<HTMLElement>(".ui-channel-message")];
  const going = rows.at(-1) ?? assert.fail("the reply on its way");

  assert.match(going.textContent ?? "", /And the nightly\?/u);
  assert.equal(going.hasAttribute("data-continues"), false, "it opens a run of its own");
});

/** Opens the thread of the message under `container` that sums it, from that summary. */
async function openThread(container: HTMLElement): Promise<void> {
  const summary =
    [...container.querySelectorAll<HTMLElement>("button")].find((button) =>
      /1 reply/u.test(button.textContent ?? ""),
    ) ?? assert.fail("the message sums its thread");

  act(() => summary.click());
  await settleQueries();
}

/** The thread standing in the page under `container`; none while it is shut. */
function threadShown(container: HTMLElement): Element | null {
  return container.querySelector(".agent-page section[aria-label='Thread']");
}

test("a wide Manager's page opens a message's thread inside Messages beside the chat, not in the panel, and its close and Escape shut it", async () => {
  const manager = managerWithThread();
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const container = await mountAgentPage(history, tasks);

  await openThread(container);

  const thread = threadShown(container) ?? assert.fail("the thread stands in the page");

  assert.match(thread.textContent ?? "", /The web app's\./u, "the thread shows its reply");
  assert.match(
    container.querySelector(".agent-page")?.textContent ?? "",
    /On it\./u,
    "the chat still stands beside it",
  );
  assert.equal(container.querySelector('aside[aria-label="Panel"]'), null, "no panel opens");

  const close =
    container.querySelector<HTMLElement>("button[aria-label='Close thread']") ??
    assert.fail("the thread offers its close");

  act(() => close.click());
  await settleQueries();
  assert.equal(threadShown(container), null, "the close shuts the thread");

  await openThread(container);
  assert.notEqual(threadShown(container), null, "the thread opens again");
  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.CLOSE_THREAD), "Escape closes the thread");
  });
  await settleQueries();
  assert.equal(threadShown(container), null, "Escape shuts the thread");
});

test("with a thread open beside a Manager's chat, ⌘F finds in whichever of the two the reader was in last", async () => {
  const manager = managerWithThread();
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const container = await mountAgentPage(history, tasks);
  await openThread(container);

  const thread = threadShown(container) ?? assert.fail("the thread stands in the page");

  const chat =
    container.querySelector(".agent-page .desktop-task-column") ??
    assert.fail("the chat stands beside it");

  /** The reader pressing in `where`, then ⌘F. */
  const findFrom = (where: Element) => {
    act(() => {
      where.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    act(() => {
      assert.ok(runAppCommand(APP_COMMAND.FIND), "the page offers find");
    });
  };

  /** Whether the find bar stands over the scope holding `inside`. */
  const barOver = (inside: Element) =>
    inside.closest(".find-scope")?.querySelector(":scope > .find-bar") != null;

  findFrom(chat);
  assert.equal(barOver(chat), true, "from the chat, it finds in the chat");
  assert.equal(barOver(thread), false, "not in the thread");

  findFrom(thread);
  assert.equal(barOver(thread), true, "from the thread, it finds in the thread");
});

test("while a Manager's thread stands alone over its chat, ⌘F finds in the thread, a link to a reply lands in its thread, and a link to a message of the chat closes the thread", async () => {
  const manager = managerWithThread();
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  let ask: (reveal: MessageReveal) => void = () => undefined;
  const held = new ManagerPagesHeld();

  /** The page under a link's standing ask, which `ask` raises. */
  function Asked(): React.ReactNode {
    const [reveal, setReveal] = useState<MessageReveal | undefined>(undefined);
    ask = setReveal;

    return createElement(
      MessageRevealProvider,
      { value: { reveal, onRevealed: () => undefined } },
      createElement(AgentRoutePage, { tasks, held }),
    );
  }

  const container = await mountAgentPage(history, tasks, Asked);
  await openThread(container);

  // The reader was in the chat last, before Messages narrowed.
  const chat =
    container.querySelector(".agent-page .desktop-task-column") ??
    assert.fail("the chat stands beside the thread");

  act(() => {
    chat.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });

  // Messages stands narrower than the chat's least and the thread's together, so the thread stands alone.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("ui-side-split") ? new DOMRect(0, 0, 600, 800) : new DOMRect();
  });
  act(() => relayout());

  const split =
    container.querySelector<HTMLElement>(".ui-side-split") ?? assert.fail("the split stands");

  assert.equal(split.hasAttribute("data-alone"), true, "the thread stands alone over the chat");

  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.FIND), "the page offers find");
  });
  assert.ok(
    container.querySelector(".manager-thread-pane > .find-bar"),
    "⌘F finds in the thread, the one pane shown",
  );

  act(() => ask({ agentId: manager.id, messageId: "reply", ask: 1 }));
  await settleQueries();
  assert.match(
    threadShown(container)?.textContent ?? "",
    /The web app's\./u,
    "a link to a reply lands in its thread",
  );

  act(() => ask({ agentId: manager.id, messageId: "first", ask: 2 }));
  await settleQueries();

  assert.equal(threadShown(container), null, "the thread closes");
  assert.equal(split.hasAttribute("data-alone"), false, "the chat shows again");
});

test("a Manager's Inbox tab lists its threads as the window's Inbox's view chooses, offering that view's menu", async () => {
  const answered: InboxItem = {
    ...ask("7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d03", "Rename the branch?", 5),
    status: INBOX_STATUS.ANSWERED,
  };

  // The window's Inbox shows Open, addressed to anyone.
  window.localStorage.setItem(SHOW_KEY, JSON.stringify(INBOX_SHOW.OPEN));
  window.localStorage.setItem(WHOSE_KEY, JSON.stringify(EVERYONES));
  handInboxItems({
    rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: [NEWER, answered] } },
  });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const manager: ListedAgent = { ...MANAGER, kind: AGENT_KIND.MANAGER };
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const container = await mountAgentPage(history, tasks);

  const inboxTab =
    [...container.querySelectorAll<HTMLElement>("[role='tab']")].find((tab) =>
      /^Inbox/u.test(tab.textContent ?? ""),
    ) ?? assert.fail("a Manager's page offers an Inbox tab");

  act(() => inboxTab.click());
  await settleQueries();

  const threads =
    container.querySelector<HTMLElement>(".agent-threads") ??
    assert.fail("the Inbox tab draws the Manager's threads");

  assert.ok(
    threads.querySelector("[aria-label='View options']") !== null,
    "the list offers the window's Inbox's view's menu",
  );
  assert.match(threads.textContent ?? "", /Ship the notes\?/u, "the open thread is listed");
  assert.doesNotMatch(
    threads.textContent ?? "",
    /Rename the branch\?/u,
    "the answered thread is left out under the window's Inbox's Open",
  );
});

/** The item a Manager's reply in its chat asks in, keyed by the reply's id. */
const CHAT_ASKING = {
  ...ask("7b8c9d0e-1f2a-4b3c-8d4e-5f6a7b8c9d04", "Cut the release?", 10),
  key: "b2c3d4e5",
};

/**
 * A Manager whose chat's reply carries `CHAT_ASKING`, its thread opened,
 * each message to the Inbox answered by `messageInbox` and each to the chat
 * by `chatAnswer`, else left on its way: the thread, its Inbox box, and what
 * was sent to the Inbox.
 */
async function openChatAsk(
  messageInbox: () => Promise<AgentInboxMessagedView> = () => new Promise(() => undefined),
  chatAnswer: Promise<FakeActAnswer> = Promise.withResolvers<FakeActAnswer>().promise,
): Promise<{ thread: Element; box: Element; messaged: readonly AgentInboxMessageParams[] }> {
  const root = "a1b2c3d4";
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const manager: ListedAgent = { ...MANAGER, kind: AGENT_KIND.MANAGER };
  handState(
    {},
    {
      tasks: IDLE_TASKS_VIEW,
      [LIVE_READ.MANAGER_CHAT]: {
        [manager.id]: {
          rows: {
            messages: [
              said(CHAT_ASKING.key, 2, "Tagging now?", root),
              said(root, 1, "Cut it?", null),
            ],
            sending: [],
          },
        },
      },
    },
  );
  handInboxItems({
    rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: [CHAT_ASKING] } },
  });

  const messaged: AgentInboxMessageParams[] = [];
  const previous = fakeActsAnswer();
  fakeActs({
    ...appBridge(),
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      return request.kind === ACT_KIND.AGENTS_CHAT_SEND ? chatAnswer : previous(request);
    },
  });

  const agents = taskAgentsOf(
    agentsControl({
      messageInbox: (params) => {
        messaged.push(params);

        return messageInbox();
      },
    }),
  );

  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager], agents });
  const container = await mountAgentPage(history, tasks);
  await openThread(container);

  const thread = threadShown(container) ?? assert.fail("the thread stands in the page");
  const box = thread.querySelector("form.inbox-answer") ?? assert.fail("the Inbox's box stands");

  return { thread, box, messaged };
}

/**
 * `openChatAsk`'s thread, the reader having picked Yes, or typed `words`
 * without picking, and pressed Send in the thread's box: the thread and what
 * was sent to the Inbox.
 */
async function answerChatAsk(
  messageInbox: () => Promise<AgentInboxMessagedView>,
  words?: string,
  chatAnswer?: Promise<FakeActAnswer>,
): Promise<{ thread: Element; messaged: readonly AgentInboxMessageParams[] }> {
  const { thread, box, messaged } = await openChatAsk(messageInbox, chatAnswer);

  if (words === undefined) {
    const yes =
      [...box.querySelectorAll<HTMLElement>("button")].find(
        (button) => button.textContent === "Yes",
      ) ?? assert.fail("the box holds the ask's options");

    act(() => yes.click());
  } else {
    typeInComposer(box, words);
  }

  await settleQueries();

  const send =
    box.querySelector<HTMLButtonElement>('button[type="submit"]') ??
    assert.fail("the box has its Send");

  act(() => send.click());
  await settleQueries();

  return { thread, messaged };
}

test("a Manager's open ask keyed by the id of a reply in its chat stands in that reply's thread's box, whose Send answers it through the Inbox with the option picked", async () => {
  const { messaged } = await answerChatAsk(() => new Promise(() => undefined));

  assert.deepEqual(
    messaged.map(({ itemId, answers }) => ({ itemId, choices: answers?.choices })),
    [{ itemId: CHAT_ASKING.id, choices: ["Yes"] }],
  );
});

test("words that answer nothing, sent from a Manager's thread while its ask waits, that the host never hears come back into the ask's box", async () => {
  const { thread } = await answerChatAsk(
    () => new Promise(() => undefined),
    "Hold on, checking the changelog first.",
    Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "The window closed." }),
  );

  const box = thread.querySelector("form.inbox-answer") ?? assert.fail("the ask still waits");
  await vi.waitFor(() =>
    assert.equal(composerEditor(box).textContent, "Hold on, checking the changelog first."),
  );
});

test("an answer to a Manager's ask in its chat's thread that did not go stands over the box, Not delivered", async () => {
  const { thread } = await answerChatAsk(() =>
    Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
  );

  const notDelivered = [...thread.querySelectorAll(".ui-channel-message")].find((row) =>
    row.querySelector('button[aria-label="Not delivered"]'),
  );

  assert.ok(notDelivered, "the answer stands as the reader's message, Not delivered");
  assert.ok(
    notDelivered.compareDocumentPosition(
      thread.querySelector("form.inbox-answer") ?? assert.fail("the box"),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
    "over the box",
  );
});

test("a Manager's open ask in its chat's thread is resolved without an answer as the Inbox resolves one: from the right-click menu of the message it stands on, and from the × over its controls, which closes its item at the revision shown", async () => {
  const closed: { itemId: string; revision: number }[] = [];
  const previous = fakeActsAnswer();
  fakeActs({
    ...appBridge(),
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind !== ACT_KIND.AGENTS_INBOX_CLOSE) return previous(request);
      const { itemId, revision } = request.payload;
      closed.push({ itemId, revision });

      return new Promise(() => undefined);
    },
  });

  const { thread } = await openChatAsk();

  const asking =
    thread.querySelector(`[data-message-id="${CHAT_ASKING.key}"]`) ??
    assert.fail("the message the ask stands on");

  act(() => {
    asking
      .querySelector(".ui-channel-message-words")
      ?.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 8 }),
      );
  });
  menuItem("Resolve");

  const close =
    thread.querySelector<HTMLButtonElement>('button[aria-label="Resolve"]') ??
    assert.fail("the ask's controls stand under Resolve's ×");

  act(() => close.click());
  await settleQueries();

  assert.deepEqual(closed, [{ itemId: CHAT_ASKING.id, revision: CHAT_ASKING.revision }]);
});

/** Leaves the agent's page standing in `history` for the Inbox and comes back to it by Back, as the window's own Back does. */
async function leaveAndComeBack(history: ReturnType<typeof createMemoryHistory>): Promise<void> {
  act(() => history.push(`/acme/inbox/${OLDER.id}`));
  await settleQueries();
  act(() => history.back());
  await settleQueries();
}

test("a Manager's page left and come back to stands on the tab and the thread it was left on, in its Inbox tab and beside its chat alike", async () => {
  const manager = managerWithThread();
  handInboxItems({
    rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { [MANAGER.id]: [NEWER, OLDER] } },
  });
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const held = new ManagerPagesHeld();

  const container = await mountAgentPage(history, tasks, () =>
    createElement(AgentRoutePage, { tasks, held }),
  );

  await openThread(container);
  await leaveAndComeBack(history);
  assert.match(
    threadShown(container)?.textContent ?? "",
    /The web app's\./u,
    "the thread beside the chat stands again",
  );

  const dock =
    container.querySelector<HTMLElement>(
      ".agent-threads-dock [role='button'], .agent-threads-dock button",
    ) ?? assert.fail("the Manager's box docks its threads");

  act(() => dock.click());
  await settleQueries();
  await leaveAndComeBack(history);

  const inboxTab =
    [...container.querySelectorAll<HTMLElement>("[role='tab']")].find((tab) =>
      /^Inbox/u.test(tab.textContent ?? ""),
    ) ?? assert.fail("a Manager's page offers an Inbox tab");

  assert.equal(inboxTab.getAttribute("aria-selected"), "true", "the Inbox tab stands chosen");
  assert.ok(
    [...container.querySelectorAll("h2")].some((heading) => heading.textContent === OLDER.title),
    "the thread it showed is shown again",
  );
});

test("a Manager's page come back to after the thread left open beside its chat was deleted stands on its chat alone, saying nothing of the thread", async () => {
  const manager = managerWithThread();
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const held = new ManagerPagesHeld();
  // The page was left on a thread whose root a rewind has since dropped from the chat.
  held.of(MANAGER.id).besideThread.setState(() => "dropped");

  const container = await mountAgentPage(history, tasks, () =>
    createElement(AgentRoutePage, { tasks, held }),
  );

  assert.equal(threadShown(container)?.textContent, undefined, "no thread stands");
  assert.match(
    container.querySelector(".agent-page")?.textContent ?? "",
    /On it\./u,
    "the chat stands",
  );
});

test("a link to a reply that brings the reader back to a Manager whose kept thread was deleted lands in the reply's thread", async () => {
  const manager = managerWithThread();
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const held = new ManagerPagesHeld();
  held.of(MANAGER.id).besideThread.setState(() => "dropped");

  // The page under the link's standing ask for the reply.
  function Asked(): React.ReactNode {
    const reveal: MessageReveal = { agentId: manager.id, messageId: "reply", ask: 1 };

    return createElement(
      MessageRevealProvider,
      { value: { reveal, onRevealed: () => undefined } },
      createElement(AgentRoutePage, { tasks, held }),
    );
  }

  const container = await mountAgentPage(history, tasks, Asked);

  assert.match(
    threadShown(container)?.textContent ?? "",
    /The web app's\./u,
    "the reply's thread stands",
  );
});

/** Lays out every chat log drawn from now on as 2000px of messages in a 600px box, as jsdom lays out nothing, its scroll kept per box. */
function chatsLaidOut(): void {
  const tops = new WeakMap<Element, number>();
  const isLog = (element: Element) => element.getAttribute("role") === "log";
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return isLog(this) ? 2000 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return isLog(this) ? 600 : 0;
  });
  vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) {
    return tops.get(this) ?? 0;
  });
  vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (
    this: Element,
    to: number,
  ) {
    tops.set(this, Math.max(0, Math.min(to, isLog(this) ? 1400 : 0)));
  });
  // jsdom has no `scrollTo` on an element, which the virtualizer writes through.
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value(this: HTMLElement, options?: ScrollToOptions) {
      if (options?.top !== undefined) this.scrollTop = options.top;
    },
  });
}

test("a Manager's chat left scrolled up and come back to stands where the reader left it", async () => {
  chatsLaidOut();
  handInboxItems({ rows: { [INBOX_SCOPE_KIND.TASK]: {}, agents: {} } });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  const manager: ListedAgent = { ...MANAGER, kind: AGENT_KIND.MANAGER };

  // Twenty messages, newest first, as the service pages them.
  const messages = Array.from({ length: 20 }, (_, at) =>
    said(`m${String(20 - at)}`, 20 - at, `Message ${String(20 - at)}.`, null),
  );

  handState(
    {},
    {
      tasks: IDLE_TASKS_VIEW,
      [LIVE_READ.MANAGER_CHAT]: { [manager.id]: { rows: { messages, sending: [] } } },
    },
  );
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const held = new ManagerPagesHeld();

  const container = await mountAgentPage(history, tasks, () =>
    createElement(AgentRoutePage, { tasks, held }),
  );

  const chatLog = () =>
    container.querySelector<HTMLElement>(".agent-page [role='log']") ??
    assert.fail("the chat's log stands");

  // The reader turns the wheel up and scrolls the chat to 300px.
  const log = chatLog();
  act(() => {
    log.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
  });
  log.scrollTop = 300;
  act(() => {
    log.dispatchEvent(new Event("scroll"));
  });
  await leaveAndComeBack(history);

  assert.equal(chatLog().scrollTop, 300, "the chat stands where it was left");
});

test("a Manager's page opened with the thread it was left on beside its chat puts the caret in the chat's box, not the thread's, and a thread the reader opens takes it", async () => {
  const manager = managerWithThread();
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const held = new ManagerPagesHeld();
  held.of(MANAGER.id).besideThread.setState(() => "first");

  const container = await mountAgentPage(history, tasks, () =>
    createElement(AgentRoutePage, { tasks, held }),
  );

  const thread = threadShown(container) ?? assert.fail("the thread stands beside the chat");

  const chat =
    container.querySelector(".agent-page .desktop-task-column") ?? assert.fail("the chat stands");

  assert.ok(chat.contains(document.activeElement), "the chat's box holds the caret");
  assert.ok(!thread.contains(document.activeElement), "the thread's box does not");

  // A thread the reader opens takes the caret into its own box, as it did.
  const close =
    container.querySelector<HTMLElement>("button[aria-label='Close thread']") ??
    assert.fail("the thread offers its close");

  act(() => close.click());
  await settleQueries();
  await openThread(container);

  const opened = threadShown(container) ?? assert.fail("the thread opens again");

  assert.ok(opened.contains(document.activeElement), "the opened thread's box holds the caret");
});

test("a Manager's page opened in a narrow Messages with the thread it was left on standing alone over its chat puts the caret in the thread's box", async () => {
  // Messages stands narrower than the chat's least and the thread's together, so the thread stands alone.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("ui-side-split") ? new DOMRect(0, 0, 600, 800) : new DOMRect();
  });

  const manager = managerWithThread();
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const held = new ManagerPagesHeld();
  held.of(MANAGER.id).besideThread.setState(() => "first");

  const container = await mountAgentPage(history, tasks, () =>
    createElement(AgentRoutePage, { tasks, held }),
  );

  act(() => relayout());
  await settleQueries();

  const split =
    container.querySelector<HTMLElement>(".ui-side-split") ?? assert.fail("the split stands");

  assert.equal(split.hasAttribute("data-alone"), true, "the thread stands alone over the chat");

  const thread = threadShown(container) ?? assert.fail("the thread stands");

  assert.ok(thread.contains(document.activeElement), "the thread's box holds the caret");
});

test("a Manager's lone thread waiting on its box to show leaves the caret in Find where the reader opened it meanwhile", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("ui-side-split") ? new DOMRect(0, 0, 600, 800) : new DOMRect();
  });

  holdFrames();

  // The thread's box stands hidden, as a surface still arriving does, until it is let show.
  let arriving = true;
  const computed = globalThis.getComputedStyle.bind(globalThis);

  vi.spyOn(globalThis, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = computed(element, pseudo);

    if (!arriving || !element.classList.contains("composer-editor")) return style;
    const hidden = document.createElement("div").style;
    hidden.cssText = style.cssText;
    hidden.visibility = "hidden";

    return hidden;
  });

  const manager = managerWithThread();
  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
  const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [manager] });
  const held = new ManagerPagesHeld();
  held.of(MANAGER.id).besideThread.setState(() => "first");
  await mountAgentPage(history, tasks, () => createElement(AgentRoutePage, { tasks, held }));
  act(() => relayout());

  act(() => {
    assert.ok(runAppCommand(APP_COMMAND.FIND), "the page offers find");
  });

  const find = document.activeElement;

  assert.ok(find instanceof HTMLInputElement, "Find holds the caret");
  arriving = false;
  await settleFrames();
  assert.ok(document.activeElement === find, "Find keeps the caret");
});

test("an agent's page whose read the network cut off, as a page torn down mid-read, says it in place and opens no issue", async () => {
  const issues: unknown[] = [];

  const recording: ShownFailureSentry = {
    captureException: (error) => {
      issues.push(error.message);

      return "";
    },
    logger: { warn: () => undefined, error: () => undefined },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({
      getPropagationContext: () => ({ traceId: "0af7651916cd43dd8448eb211c80319c" }),
    }),
  };

  const previous = fakeActsAnswer();
  fakeActs({
    ...appBridge(),
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind !== ACT_KIND.AGENTS_PAGE) return previous(request);

      // What the read answers when every fetch of the page fails with no status: `account-call.ts`'s network fault, as `hosted-link.ts` carries it.
      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value: {
          failure: AGENT_CALL_FAILURE.UNANSWERED,
          cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: "network", errorName: "TypeError" },
        },
      });
    },
  });

  const uninstall = installShownFailureReporter(
    (report) => sendShownFailure(recording, report),
    testQueryClientNow(),
  );

  try {
    const history = createMemoryHistory({ initialEntries: [`/acme/agent/${MANAGER.id}`] });
    const tasks = tasksControl({ shown: true, workspace: ACME, listedAgents: [] });
    const container = await mountAgentPage(history, tasks);

    assert.ok(container.querySelector("[role='alert']"), "the page says its read failed");
  } finally {
    uninstall();
  }

  assert.deepEqual(issues, []);
});
