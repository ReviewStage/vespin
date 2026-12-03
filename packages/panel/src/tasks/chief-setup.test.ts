// @vitest-environment jsdom

/**
 * chief-setup.test.ts -- the reader's Chief of Staff's chat where the
 * models' read failed before any listed them: it says so over its box with
 * Try again, however much of the chat is read, and holds Send, rather than
 * sending a message the service refuses with nothing here to mend it.
 * Synthetic throughout.
 */

import assert from "node:assert/strict";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { AgentRoutePage } from "../desktop/desktop-agent-page.js";
import { ManagerPagesHeld } from "../desktop/manager-page-held.js";
import { RoutedExitsProvider } from "../places/routed-exits.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import {
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import {
  agentsControl,
  pushedTranscripts,
  taskAgentsOf,
  tasksControl,
} from "../testing/tasks-control.js";

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const READER = { userId: "user-reader", name: "Dana Reyes" };

const CHIEF: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Chief of Staff",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  startedBy: READER,
};

/** The Chief of Staff's newest message, a page of older ones under it unread. */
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

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

/** The reader's Chief of Staff's page, opened where the models' read failed with none listed, and every message its box sent. */
async function openChief() {
  const sent: string[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.AGENTS_CHAT_SEND) sent.push(request.payload.text);

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);

  handState(
    {},
    {
      tasks: { ...IDLE_TASKS_VIEW, taskAgents: [CHIEF] },
      // Note that the chat's newest page stands over older ones, so its start, and the setup heading it, are not drawn.
      [LIVE_READ.MANAGER_CHAT]: { [CHIEF.id]: { rows: { messages: [SAID], before: 1 } } },
    },
  );

  const tasks = tasksControl({
    shown: true,
    workspace: ACME,
    listedAgents: [CHIEF],
    me: READER.userId,
    agents: taskAgentsOf(
      agentsControl({ me: READER.userId, models: undefined, modelsFailed: true }),
    ),
  });

  const history = createMemoryHistory({ initialEntries: [`/acme/agent/${CHIEF.id}`] });
  const root = createRootRoute();
  const places = createRoute({ getParentRoute: () => root, id: "places" });
  const workspace = createRoute({ getParentRoute: () => places, path: "/$workspace" });
  const held = new ManagerPagesHeld();

  const agent = createRoute({
    getParentRoute: () => workspace,
    path: "agent/$agentId",
    component: () => createElement(AgentRoutePage, { tasks, held }),
  });

  const router = createRouter({
    routeTree: root.addChildren([places.addChildren([workspace.addChildren([agent])])]),
    history,
  });

  const container = document.body.appendChild(document.createElement("div"));
  const drawn = createRoot(container);
  roots.push(drawn);
  act(() =>
    drawn.render(
      withQueryClient(
        createElement(RoutedExitsProvider, null, createElement(RouterProvider, { router })),
      ),
    ),
  );
  await settle();

  return { container, sent };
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
});

test("the reader's Chief of Staff, where the models' read failed with none listed, says so with Try again over its box and holds Send, its older pages unread", async () => {
  const { container, sent } = await openChief();

  assert.match(container.textContent ?? "", /could not be read/u);
  assert.ok(
    [...container.querySelectorAll("button")].some((button) => button.textContent === "Try again"),
    "the note offers Try again",
  );

  typeInComposer(container, "Plan my week");
  pressInComposer(container, "Enter");
  await settle();

  assert.deepEqual(sent, []);
});
