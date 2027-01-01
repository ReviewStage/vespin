// @vitest-environment jsdom

import {
  AGENT_KIND,
  AGENT_STATUS,
  CHECK_SUMMARY,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  MANAGER_OVERVIEW_ROWS,
  MANAGER_OVERVIEW_SECTION,
} from "@repo/features/manager-overview-model";
import { DESCRIPTION_ACTOR, TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { ADDRESS, type Address } from "../places/pressed-address.js";
import { OpenAddressesHere } from "../tasks/use-open-link.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { tasksControl } from "../testing/tasks-control.js";
import { ManagerSidebarOverview } from "./manager-sidebar-overview.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.now();
const MINUTE = 60_000;

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const MANAGER: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.6",
  effort: "high",
  title: "Release manager",
  createdAt: NOW - 60 * MINUTE,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
  startedBy: { userId: "user-reader", name: "Dana Reyes" },
};

const { kind: _kind, ...CODER } = MANAGER;

function taskOf(name: string, patch: Partial<TaskSummary> = {}): TaskSummary {
  return {
    id: `task-${name}`,
    workspaceId: ACME.id,
    name,
    createdAt: NOW - 60 * MINUTE,
    updatedAt: NOW - 10 * MINUTE,
    repository: null,
    status: TASK_STATUS.IN_PROGRESS,
    origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: MANAGER.id },
    ...patch,
  };
}

const RESTING_TASK = taskOf("Sign the build");
const WORKING_TASK = taskOf("Write the notes", { createdAt: NOW - 90 * MINUTE });

const DONE_TASK = taskOf("Cut the branch", {
  status: TASK_STATUS.DONE,
  completedAt: NOW - 5 * MINUTE,
  updatedAt: NOW - 5 * MINUTE,
});

const RESTING: ListedAgent = {
  ...CODER,
  id: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c01",
  taskId: RESTING_TASK.id,
  title: "Signing agent",
  startedByAgentId: MANAGER.id,
  runStartedAt: NOW - 9 * MINUTE,
  settledAt: NOW - 2 * MINUTE,
};

const WORKING: ListedAgent = {
  ...CODER,
  id: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c02",
  taskId: WORKING_TASK.id,
  title: "Notes agent",
  startedByAgentId: MANAGER.id,
  status: AGENT_STATUS.RUNNING,
  runStartedAt: NOW - 30 * MINUTE,
};

const PULL_REQUEST = {
  number: 4242,
  title: "Sign the desktop build",
  url: "https://github.com/acme/launch/pull/4242",
  state: PULL_REQUEST_STATE.OPEN,
  checks: CHECK_SUMMARY.NONE,
  additions: 12,
  deletions: 3,
  changedFiles: 2,
};

const LISTED: ListedTasksView = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  listed: true,
  workspaces: [ACME],
  tasks: [DONE_TASK, WORKING_TASK, RESTING_TASK],
  taskAgents: [MANAGER, RESTING, WORKING],
  agentPullRequests: [{ agentId: RESTING.id, taskId: RESTING_TASK.id, pullRequest: PULL_REQUEST }],
};

afterEach(() => {
  testQueryClientNow().clear();
  document.body.innerHTML = "";
});

async function drawOverview(listed: ListedTasksView) {
  fakeActs({ act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }) });
  handState({}, { tasks: listed });
  const onShowAgent = vi.fn();
  const onSelect = vi.fn();
  const openHere = vi.fn((_address: Address) => true);
  const tasks = tasksControl({ workspace: ACME, agentsCarried: true, onShowAgent, onSelect });
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => act(() => root.unmount()));
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          OpenAddressesHere,
          { value: openHere },
          createElement(ManagerSidebarOverview, { tasks, managerId: MANAGER.id }),
        ),
      ),
    ),
  );
  await settleQueries();

  const rows = (label: string) => [
    ...container.querySelectorAll<HTMLElement>(`section[aria-label="${label}"] .ui-list-row`),
  ];

  const buttonOf = (label: string, words: string) => {
    const row = rows(label).find((each) => each.textContent?.includes(words));
    const button = row?.querySelector<HTMLElement>("button");

    if (button == null) throw new Error(`No ${words} row is drawn under ${label}.`);

    return button;
  };

  const press = (label: string, words: string) => act(() => buttonOf(label, words).click());

  const middlePress = (label: string, words: string) =>
    act(() => {
      buttonOf(label, words).dispatchEvent(
        new MouseEvent("auxclick", { bubbles: true, button: 1 }),
      );
    });

  return { container, rows, press, middlePress, onShowAgent, onSelect, openHere };
}

test("lists working agents first, open tasks before done ones, and each pull request by number and title", async () => {
  const { rows } = await drawOverview(LISTED);
  const words = (label: string) => rows(label).map((row) => row.textContent);

  expect(words("Agents")).toEqual([
    expect.stringContaining("Notes agent"),
    expect.stringContaining("Signing agent"),
  ]);
  expect(rows("Agents")[1]?.querySelector("time")).not.toBeNull();
  expect(words("Tasks")).toEqual(["Sign the build", "Write the notes", "Cut the branch"]);
  expect(words("Pull requests")).toEqual(["#4242 Sign the desktop build"]);
});

test("a row opens its agent, its task, or its pull request", async () => {
  const { press, onShowAgent, onSelect, openHere } = await drawOverview(LISTED);

  press("Agents", "Notes agent");
  expect(onShowAgent).toHaveBeenCalledExactlyOnceWith(WORKING_TASK.id, WORKING.id);

  press("Tasks", "Cut the branch");
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(DONE_TASK.id);

  press("Pull requests", "#4242");
  expect(openHere).toHaveBeenCalledOnce();
  expect(openHere.mock.calls[0]?.[0]).toMatchObject({
    kind: ADDRESS.PULL_REQUEST,
    number: PULL_REQUEST.number,
  });
});

test("a middle press opens a task in a browser tab and a pull request on GitHub", async () => {
  const openInTab = vi.fn();
  const openGitHub = vi.fn();
  onTestFinished(fakeAppPlatform({ ...QUIET_PANEL, openInTab, openGitHub }));
  const { middlePress, onSelect, openHere } = await drawOverview(LISTED);

  middlePress("Tasks", "Cut the branch");
  expect(openInTab).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining(encodeURIComponent(DONE_TASK.id)),
  );

  middlePress("Pull requests", "#4242");
  expect(openGitHub).toHaveBeenCalledExactlyOnceWith(PULL_REQUEST.url);
  expect(onSelect).not.toHaveBeenCalled();
  expect(openHere).not.toHaveBeenCalled();
});

test("names what a manager has none of, without listing another manager's work", async () => {
  const other = "9a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c09";

  const { rows } = await drawOverview({
    ...LISTED,
    tasks: [{ ...RESTING_TASK, origin: { actor: DESCRIPTION_ACTOR.AGENT, agentId: other } }],
    taskAgents: [MANAGER, { ...RESTING, startedByAgentId: other }],
  });

  expect(rows("Agents").map((row) => row.textContent)).toEqual(["No agents"]);
  expect(rows("Tasks").map((row) => row.textContent)).toEqual(["No tasks"]);
  expect(rows("Pull requests").map((row) => row.textContent)).toEqual(["No pull requests"]);
});

test("a long list stands cut until it is asked for whole", async () => {
  const cap = MANAGER_OVERVIEW_ROWS[MANAGER_OVERVIEW_SECTION.OPEN_TASKS];
  const tasks = Array.from({ length: cap + 2 }, (_, at) => taskOf(`Step ${at}`));
  const { container, rows } = await drawOverview({ ...LISTED, tasks, taskAgents: [MANAGER] });

  expect(rows("Tasks")).toHaveLength(cap);

  const more = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Show 2 more",
  );

  act(() => more?.click());
  expect(rows("Tasks")).toHaveLength(cap + 2);
});
