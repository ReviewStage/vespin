// @vitest-environment jsdom

import {
  AGENT_STATUS,
  CHECK_SUMMARY,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { HOST_LIVE, IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateDelivery } from "@repo/host/app-state";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, createElement, type ReactElement } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { DRAFT_PLACE, type DraftWriter, useDraftWriter } from "../composer-drafts.js";
import { createPanelRouter } from "../panel-router.js";
import { FAKE_ANSWER, fakeActs, fakeAppBridge, fakeAppBridgeCalls } from "../testing/app-bridge.js";
import { handState, type WrittenTasksView } from "../testing/app-state.js";
import { drawAppWindow, letAppWindowGo, settleWindow } from "../testing/app-window.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { ShellPlaces, useShellPlaces } from "./desktop-shell.js";
import { prefetchAgentPlaces } from "./pages-on-demand.js";

let draws = 0;

let writer: DraftWriter | undefined;

function CountedPlaces(): ReactElement {
  useShellPlaces();
  writer = useDraftWriter();
  draws += 1;

  return createElement(ShellPlaces);
}

const { "/places": places } = createPanelRouter(
  createMemoryHistory(),
  new QueryClient(),
).routesById;

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const OPEN_TASK = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const OTHER_TASK = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

const OTHER_AGENT: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: OTHER_TASK,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Background work",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const OPEN_AGENT: ListedAgent = {
  ...OTHER_AGENT,
  id: "6f7a8b9c-0d1e-4f2a-9b3c-4d5e6f7a8b9c",
  taskId: OPEN_TASK,
  title: "Open work",
};

const VIEW = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  listed: true,
  workspaces: [ACME],
  tasks: [OPEN_TASK, OTHER_TASK].map((id, at) => ({
    id,
    workspaceId: ACME.id,
    name: `Task ${String(at + 1)}`,
    createdAt: 1,
    updatedAt: 2,
    repository: null,
    agents: { total: 1, working: 0, pullRequestTotal: 0 },
  })),
  taskAgents: [OPEN_AGENT, OTHER_AGENT],
} satisfies WrittenTasksView;

const OPEN_VIEW = { ...VIEW, activeTaskId: OPEN_TASK };

beforeAll(async () => {
  places.update({ component: CountedPlaces });
  await prefetchAgentPlaces();
});

afterAll(() => {
  places.update({ component: ShellPlaces });
});

beforeEach(() => {
  installScrollIntoView();
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(performance.now()));

    return 0;
  });
});

afterEach(() => {
  letAppWindowGo();
  testQueryClientNow().clear();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const PULL_REQUEST = {
  number: 1,
  title: "Fix the refresh",
  state: PULL_REQUEST_STATE.OPEN,
  checks: CHECK_SUMMARY.NONE,
  additions: 1,
  deletions: 1,
  url: "https://github.com/acme/app/pull/1",
  agentId: OTHER_AGENT.id,
};

type Entries = AppStateDelivery["entries"];

function withLists(change: Partial<WrittenTasksView>): Entries {
  const tasks: WrittenTasksView = { ...OPEN_VIEW, ...change };

  return { tasks };
}

const TICKS: readonly (readonly [string, Entries])[] = [
  ["an agent of another task goes unseen", { agents: { unseen: [OTHER_AGENT.id] } }],
  ["a task's write is out", { tasks: { ...OPEN_VIEW, pendingTasks: [OTHER_TASK] } }],
  ["the host is catching up", { tasks: { ...OPEN_VIEW, live: HOST_LIVE.CATCHING_UP } }],
  [
    "a pull request opens on another task",
    withLists({ taskPullRequests: [{ taskId: OTHER_TASK, pullRequests: [PULL_REQUEST] }] }),
  ],
  [
    "another task is renamed",
    withLists({
      tasks: OPEN_VIEW.tasks.map((task) =>
        task.id === OTHER_TASK ? { ...task, name: "Renamed" } : task,
      ),
    }),
  ],
  [
    "an agent of another task starts running",
    withLists({ taskAgents: [OPEN_AGENT, { ...OTHER_AGENT, status: AGENT_STATUS.RUNNING }] }),
  ],
  ["the service cannot be reached", { network: { online: true, reachable: false } }],
];

async function drawOpenTask(): Promise<(entries: Entries) => Promise<void>> {
  let version = 1;
  const listeners = new Set<(delivery: AppStateDelivery) => void>();

  const push = (entries: Entries) => {
    version += 1;
    act(() => {
      for (const listener of listeners) listener({ version, entries });
    });
  };

  fakeActs({
    act: (request) => {
      if (request.kind !== ACT_KIND.TASKS_SELECT) {
        return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
      }

      push({ tasks: OPEN_VIEW });

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
    },
  });
  handState({}, { tasks: VIEW });
  fakeAppBridge({
    ...fakeAppBridgeCalls(),
    onAppState: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  });
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/task/${OPEN_TASK}`);

  return async (entries) => {
    push(entries);
    await settleWindow();
  };
}

function pageOnScreen(): string | null | undefined {
  return document.querySelector("h1")?.textContent;
}

test.each(TICKS)("the shell draws nothing when %s", async (_, tick) => {
  const deliver = await drawOpenTask();
  const before = draws;

  await deliver(tick);

  expect(pageOnScreen()).toBe("Task 1");
  expect(draws - before).toBe(0);
});

test("the shell draws the open task's new name", async () => {
  const deliver = await drawOpenTask();

  await deliver(
    withLists({ tasks: OPEN_VIEW.tasks.map((task) => ({ ...task, name: "Renamed" })) }),
  );

  expect(pageOnScreen()).toBe("Renamed");
});

test("an open task's agent tab is marked unread once its agent goes unseen", async () => {
  const deliver = await drawOpenTask();
  const unreadTabs = () => document.querySelectorAll('[data-unread="true"]').length;
  expect(unreadTabs()).toBe(0);

  await deliver({ agents: { unseen: [OPEN_AGENT.id] } });

  expect(unreadTabs()).toBe(1);
});

test("the shell draws nothing as words are typed into a new agent's draft", async () => {
  await drawOpenTask();
  const place = { kind: DRAFT_PLACE.NEW_AGENT, taskId: OPEN_TASK, draftId: "draft" };

  const type = async (text: string) => {
    act(() => writer?.update(place, (was) => ({ ...was, text })));
    await settleWindow();
  };

  await type("F");
  const before = draws;
  await type("Fix the invite email");

  expect(pageOnScreen()).toBe("Task 1");
  expect(draws - before).toBe(0);
});
