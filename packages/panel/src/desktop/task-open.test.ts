// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { Task } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { OWN_TRANSCRIPT } from "@repo/host/app-state";
import { agentTab } from "@repo/ui/tab-strip-model";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test } from "vitest";
import { MAIN_TAB } from "../tasks/task-tab-model.js";
import { NO_LOOKS } from "../tasks/use-task-looks.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import {
  agentsControl,
  taskAgentsOf,
  tasksControl,
  tellingTranscripts,
} from "../testing/tasks-control.js";
import { windowRouter } from "../testing/window-router.js";
import { appStateQuery } from "../use-app-state.js";
import { DesktopTasks } from "./desktop-tasks.js";

/**
 * task-open.test.ts -- a task opens on its agent's tab at once: the
 * transcript is followed from the agent's id before the task's list of
 * agents answers, the page draws from the task's listed row while its
 * description was never read, and a read that never answered and failed
 * offers Try again in its own place, never a page over the task. Synthetic
 * throughout.
 */

const TASK: Task = {
  id: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  workspaceId: "workspace-personal",
  name: "Teammate invitations",
  createdAt: 1,
  updatedAt: 2,
  repository: null,
  description: { body: "", assumptions: [] },
};

const AGENT: AgentSummary = {
  id: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  taskId: TASK.id,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Invite expiry job",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const roots: Root[] = [];

beforeEach(installScrollIntoView);

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

/** A host that records each transcript the window holds and lays none of its pages. */
function heldTranscript() {
  const telling = tellingTranscripts();

  return { followed: () => telling.asked.map((transcript) => transcript.agentId) };
}

/** The task's row as the sidebar lists it, naming its one agent. */
const ROW = {
  id: TASK.id,
  workspaceId: TASK.workspaceId,
  name: TASK.name,
  createdAt: TASK.createdAt,
  updatedAt: TASK.updatedAt,
  repository: TASK.repository,
  agents: {
    total: 1,
    working: 0,
    pullRequestTotal: 0,
  },
};

/** The task's page opened on its agent's tab: the task `read` or still being read, the agents listed or not yet. */
function opened(input: { read: boolean; listed: boolean }): TasksControl {
  return tasksControl({
    tasks: [ROW],
    page: TASKS_PAGE.TASK,
    activeTaskId: TASK.id,
    region: input.read ? { kind: TASK_REGION.READY, task: TASK } : { kind: TASK_REGION.READING },
    mainTabs: {
      ...tasksControl().mainTabs,
      tabs: input.listed ? [agentTab(AGENT.id)] : [],
      // The tab the task's row chose before its agents were read (`use-main-tabs.ts`).
      tab: agentTab(AGENT.id),
      openAgents: input.listed ? [AGENT.id] : undefined,
    },
    agents: taskAgentsOf(
      agentsControl({
        agents: input.listed ? [AGENT] : undefined,
        agentIds: input.listed ? [AGENT.id] : undefined,
      }),
    ),
  });
}

function mount(tasks: TasksControl) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const draw = (next: TasksControl) =>
    act(() =>
      root.render(
        windowRouter().provide(
          withQueryClient(
            createElement(DesktopTasks, {
              looks: NO_LOOKS,
              tasks: next,
            }),
          ),
        ),
      ),
    );

  draw(tasks);

  return { container, draw };
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

test("a task opened on an agent whose list is still read follows the agent's transcript at once", async () => {
  const held = heldTranscript();
  mount(opened({ read: true, listed: false }));
  await settle();

  assert.deepEqual(
    held.followed(),
    [AGENT.id],
    "the transcript is followed before the list answers",
  );
});

test("a task whose description was never read and could not be read draws from its listed row, offering Try again in the description's place", async () => {
  handState({}, { tasks: { ...IDLE_TASKS_VIEW, tasks: [ROW] } });
  const failed = opened({ read: false, listed: true });

  const page = mount({
    ...failed,
    region: { kind: TASK_REGION.FAILED },
    mainTabs: { ...failed.mainTabs, tab: MAIN_TAB.OVERVIEW },
  });

  await settle();

  const document = page.container.querySelector(".desktop-document");
  assert.match(document?.textContent ?? "", /Teammate invitations/u, "the title, from the row");
  assert.match(document?.textContent ?? "", /The description could not be read\./u);
  assert.ok(
    [...(document?.querySelectorAll("button") ?? [])].some((button) =>
      /Retry/u.test(button.textContent ?? ""),
    ),
    "Try again, in the description's place",
  );
});

test("a transcript never read whose read failed offers Try again in the log's place", async () => {
  heldTranscript();
  const page = mount(opened({ read: true, listed: true }));
  await settle();

  act(() =>
    testQueryClientNow().setQueryData(appStateQuery.queryKey, (document) =>
      document === undefined
        ? undefined
        : {
            ...document,
            version: document.version + 1,
            [LIVE_READ.TRANSCRIPT]: { [AGENT.id]: { [OWN_TRANSCRIPT]: { failed: true as const } } },
          },
    ),
  );
  await settle();

  const log = page.container.querySelector(".desktop-agent .agent-tab");
  assert.match(log?.textContent ?? "", /The transcript could not be read\./u);
  assert.ok(
    [...(log?.querySelectorAll("button") ?? [])].some((button) =>
      /Retry/u.test(button.textContent ?? ""),
    ),
    "Try again, in the log's place",
  );
});

test("a task neither listed nor ever read whose read failed offers Retry and Close task in its place", async () => {
  handState({}, { tasks: { ...IDLE_TASKS_VIEW, tasks: [] } });
  const left: string[] = [];
  const failed = opened({ read: false, listed: false });

  const page = mount({
    ...failed,
    region: { kind: TASK_REGION.FAILED },
    onLeaveTask: () => left.push(TASK.id),
  });

  await settle();

  const buttons = [...page.container.querySelectorAll("button")];
  assert.ok(buttons.some((button) => button.textContent === "Retry"));
  act(() => buttons.find((button) => button.textContent === "Close task")?.click());
  assert.deepEqual(left, [TASK.id], "Close task leaves the task");
});
