// @vitest-environment jsdom

import assert from "node:assert/strict";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { INBOX_STATUS, INBOX_WIRE_VERSION } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import type { Task } from "@repo/features/task-wire";
import { TASK_REGION, TASKS_PAGE } from "@repo/features/tasks-model";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { agentTab } from "@repo/ui/tab-strip-model";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test } from "vitest";
import { useAgentRoute } from "../agent-route.js";
import { type InboxRoute, useInboxRoute } from "../inbox-route.js";
import { useLinkReads } from "../places/link-reads.js";
import { usePlaceArrivals } from "../places/place-binding.js";
import { usePlaceLeave } from "../places/place-leave.js";
import { useWindowPlace } from "../places/routed-places.js";
import { SHELL_ROOM } from "../shell-room.js";
import { useTaskRoute } from "../task-route.js";
import { MAIN_TAB } from "../tasks/task-tab-model.js";
import { NO_LOOKS } from "../tasks/use-task-looks.js";
import { type TasksControl, useTasksTab } from "../tasks/use-tasks-tab.js";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import {
  agentsControl,
  taskAgentsOf,
  tasksControl,
  tellingTranscripts,
} from "../testing/tasks-control.js";
import { windowRouter } from "../testing/window-router.js";
import { useHomeRoute, useUnknownWorkspaceRoute } from "../workspace-routes.js";
import { DesktopTasks } from "./desktop-tasks.js";

/**
 * task-open.test.ts -- a task opens on its agent's tab at once: the
 * transcript is followed from the agent's id before the task's list of
 * agents answers, the page draws from the task's listed row while its
 * description was never read, and a read that never answered and failed
 * offers Try again in its own place, never a page over the task; and one
 * opened from a list lands on its details. Synthetic throughout.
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
      /Try again/u.test(button.textContent ?? ""),
    ),
    "Try again, in the description's place",
  );
});

/** Two workspaces the account is in, the second holding the task an Inbox item stands on. */
const PERSONAL = {
  id: "workspace-personal",
  name: "Personal",
  slug: "personal",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

/** The task list as it stands: one task of Acme's, and not the task a kept Inbox row names, which aged out of it. */
const LISTED = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  workspaces: [PERSONAL, ACME],
  tasks: [{ ...ROW, id: "alerts", workspaceId: ACME.id, name: "Alerts" }],
};

/** The tab's own hook mounted alone, as the window's root holds it, handing on its control and the Inbox as the router stands it. */
function mountTab(tasks: typeof LISTED = LISTED) {
  let control: TasksControl | undefined;
  let inbox: InboxRoute | undefined;

  function Probe() {
    const placeLeave = usePlaceLeave();
    const homeView = useHomeRoute({ listed: () => control?.workspace?.slug });

    control = useTasksTab({
      tasks,
      run: { fixtureMode: false, profile: "idle" },
      signedIn: true,
      account: "dev@example.com",
      shown: true,
      unseenAgents: [],
      onOpenIntegrations: () => undefined,
      onOpenApiKeys: () => undefined,
      onOpenSettings: () => undefined,
      placeLeave,
      room: SHELL_ROOM.WIDE,
      agentView: useAgentRoute(),
      unknownWorkspaceView: useUnknownWorkspaceRoute(),
      homeView,
      taskView: useTaskRoute(),
      place: useWindowPlace().place,
      arrivals: usePlaceArrivals(),
      linkReads: useLinkReads(),
      visitTask: () => false,
      openTask: () => false,
      startStands: () => undefined,
      leaveStart: () => false,
    }).control;
    inbox = useInboxRoute();

    return null;
  }

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(windowRouter().provide(withQueryClient(createElement(Probe)))));

  return {
    control: () => control ?? assert.fail("the tab stands"),
    inbox: () => inbox ?? assert.fail("the Inbox's route stands"),
  };
}

test("a link to a kept Inbox item whose task the list no longer carries opens in the workspace the service names, since the row names none", async () => {
  const itemId = "5d1e2f3a-4b5c-4d6e-8f70-819203a4b5c6";

  const kept = {
    id: itemId,
    agentId: AGENT.id,
    key: "b5c6",
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: "Retry failed emails?",
    needsReply: true,
    status: INBOX_STATUS.OPEN,
    postedAt: 1_000,
    updatedAt: 1_000,
  };

  handState(
    {},
    {
      tasks: LISTED,
      [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: { "aged-out": [kept] } } },
    },
  );

  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true),
    [ACT_KIND.AGENTS_INBOX_ITEM_HOME]: () =>
      Promise.resolve({ agentId: AGENT.id, taskId: "aged-out", workspaceId: ACME.id }),
  });

  const tab = mountTab();
  await settle();
  act(() =>
    tab.control().onOpenLink({
      workspace: PERSONAL.slug,
      place: { kind: LINK_DESTINATION.INBOX_ITEM, itemId },
    }),
  );
  await settle();

  // Note that the list carries no row of the task, so only the service's answer names Acme.
  assert.deepEqual(tab.inbox().chosen, {
    taskId: "aged-out",
    itemAgentId: AGENT.id,
    itemId,
    opened: true,
  });
  assert.equal(tab.control().workspace?.id, ACME.id);
});

test("a task opened from a list in a wide room lands on its details, not on an agent's tab", async () => {
  const open = { ...LISTED, activeTaskId: "alerts" };
  handState({}, { tasks: open });
  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.TASKS_SELECT]: () => Promise.resolve(true) });

  const tab = mountTab(open);
  await settle();
  act(() => tab.control().onSelect("alerts"));
  await settle();

  assert.equal(tab.control().mainTabs.tab, MAIN_TAB.OVERVIEW);
});
