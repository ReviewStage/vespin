// @vitest-environment jsdom

import assert from "node:assert/strict";
import { CALL_FAULT } from "@repo/features";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { FAILURE_FACT } from "@repo/features/failure-facts";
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
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { HTTP_STATUS } from "@repo/wire";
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
import { afterEach, beforeAll, beforeEach, test, vi } from "vitest";
import { useOfferedModels } from "../account-choices.js";
import { AgentRoutePage } from "../desktop/desktop-agent-page.js";
import { ManagerPagesHeld } from "../desktop/manager-page-held.js";
import { installShownFailureReporter } from "../failure-report.js";
import { RoutedExitsProvider } from "../places/routed-exits.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState, signedInAs, writeExperiments } from "../testing/app-state.js";
import {
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import { settle, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { stagedChatReads } from "../testing/staged-chats.js";
import {
  agentsControl,
  pushedTranscripts,
  taskAgentsOf,
  tasksControl,
} from "../testing/tasks-control.js";
import { ChiefModelsUnread, useChiefBox } from "./chief-setup.js";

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

const ASKED: InboxItem = {
  id: "a1b2c3d4-0000-4000-8000-000000000002",
  agentId: CHIEF.id,
  key: SAID.id,
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "How should I get started?",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  startedBy: READER,
  waitsOn: READER,
  thread: [
    {
      id: "a1b2c3d4-0000-4000-8000-000000000003",
      author: INBOX_MESSAGE_AUTHOR.AGENT,
      text: SAID.text,
      ask: {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Set up a team" }, { label: "Triage issues" }],
        status: INBOX_ASK_STATUS.OPEN,
      },
      createdAt: 2_000,
    },
  ],
  postedAt: 2_000,
  updatedAt: 2_000,
};

const roots: Root[] = [];

const PAST_REPORT_LAPSE_MS = 60 * 60 * 1000;

async function openChief(
  asks: readonly InboxItem[] = [],
  patch: Parameters<typeof handState>[1] = {},
) {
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
      ...patch,
      ...stagedChatReads({
        chats: { [CHIEF.id]: { rows: { messages: [SAID], before: 1, asks } } },
      }),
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
    component: function AgentRouted() {
      const { agentId } = useParams({ from: "/places/$workspace/agent/$agentId" });

      return createElement(AgentRoutePage, { agentId, tasks, held });
    },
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

  assert.match(container.textContent ?? "", /Couldn't load/u);
  assert.ok(
    [...container.querySelectorAll("button")].some((button) => button.textContent === "Try again"),
    "the note offers Try again",
  );

  typeInComposer(container, "Plan my week");
  pressInComposer(container, "Enter");
  await settle();

  assert.deepEqual(sent, []);
});

function reportedFailures() {
  const warned: string[] = [];
  const issues: string[] = [];

  const sentry: ShownFailureSentry = {
    captureException: (error) => {
      issues.push(error.name);

      return "";
    },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({ getPropagationContext: () => ({ traceId: "" }) }),
    logger: { warn: (line) => warned.push(line), error: () => undefined },
  };

  const uninstall = installShownFailureReporter(
    (report) => sendShownFailure(sentry, report),
    testQueryClientNow(),
  );

  return { warned, issues, uninstall };
}

const SIGNED_IN = {
  account: signedInAs({ id: READER.userId, email: "dana@example.com", name: READER.name }).account,
  tasks: { ...IDLE_TASKS_VIEW, taskAgents: [CHIEF], workspaces: [ACME] },
};

test("a models read the service refused as too old an app is reported by its cause, not raised as an issue", async () => {
  const cause = {
    _tag: FAILURE_FACT.HOSTED_UNANSWERED,
    status: HTTP_STATUS.UPGRADE_REQUIRED,
    code: "host-upgrade-needed",
  } as const;

  const { warned, issues, uninstall } = reportedFailures();

  const { container } = await openChief([], {
    ...SIGNED_IN,
    [LIVE_READ.MODELS]: { [READER.userId]: { [ACME.id]: { failed: true, cause } } },
  });

  uninstall();
  assert.match(container.textContent ?? "", /Couldn't load the models/u);
  assert.deepEqual(issues, []);
  assert.deepEqual(warned, ["A failure was shown on models.read: host-upgrade-needed"]);
});

test("a models read that lost the network keeps its cause while it is read again, and a later failure with no cause raises an issue", async () => {
  const cause = { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK } as const;

  const later = Date.now() + PAST_REPORT_LAPSE_MS;
  vi.spyOn(Date, "now").mockReturnValue(later);

  function ChiefNote() {
    const { held } = useOfferedModels();
    const failed = held.standing === HELD_STANDING.NEVER_FAILED;
    const box = useChiefBox(CHIEF, heldValue(held)?.models, failed);

    return createElement(ChiefModelsUnread, { box, read: () => undefined });
  }

  const { warned, issues, uninstall } = reportedFailures();

  handState(
    {},
    {
      ...SIGNED_IN,
      [LIVE_READ.MODELS]: { [READER.userId]: { [ACME.id]: { failed: true, cause } } },
    },
  );

  const container = document.body.appendChild(document.createElement("div"));
  const drawn = createRoot(container);
  roots.push(drawn);
  act(() => drawn.render(withQueryClient(createElement(ChiefNote))));
  await settle();
  act(() => writeExperiments({}, { ...SIGNED_IN, [LIVE_READ.MODELS]: {} }));
  await settle();

  assert.match(container.textContent ?? "", /Couldn't load the models/u);
  assert.deepEqual(issues, []);
  assert.deepEqual(warned, ["A failure was shown on models.read: network"]);

  act(() =>
    writeExperiments(
      {},
      { ...SIGNED_IN, [LIVE_READ.MODELS]: { [READER.userId]: { [ACME.id]: { failed: true } } } },
    ),
  );
  await settle();

  uninstall();
  assert.deepEqual(issues, ["models.read"]);
});

test("a Chief of Staff's message asking the reader, with no reply yet, says Needs you under it", async () => {
  const { container } = await openChief([ASKED]);

  assert.match(container.textContent ?? "", /Needs you/u);
});
