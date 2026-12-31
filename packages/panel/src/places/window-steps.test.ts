// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { MANAGER_VIEW } from "@repo/features/manager-overview-model";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { type TaskListFollowing, taskListFollowing } from "@repo/host/task-list-following";
import { changesTab } from "@repo/ui/tab-strip-model";
import { QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { PanelHostData } from "../host-data.js";
import { type RouteAccess, UNREAD_ROUTE_ACCESS } from "../route-gates.js";
import { PULL_REQUEST_VIEW } from "../tasks/task-tab-model.js";
import { type ListingTasksControl, tasksControl } from "../testing/tasks-control.js";
import { useHistoryRows } from "./history-rows.js";
import {
  type KnownSteps,
  type Place,
  routedPlace,
  STEP_WRITE,
  type StepReach,
  taskPlace,
  useStepReach,
  visitWrite,
} from "./window-steps.js";

const ARCHIVED: ListedAgent = {
  id: "7a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  taskId: null,
  model: "claude-opus-5-5",
  effort: "high",
  title: "Archived",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  workspaceId: "workspace",
  repository: null,
  archivedAt: 2,
};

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

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

async function drawnReach(
  tasks: ListingTasksControl,
  following: TaskListFollowing,
  access: RouteAccess = UNREAD_ROUTE_ACCESS,
): Promise<() => StepReach | undefined> {
  let reach: StepReach | undefined;

  function Probe() {
    reach = useStepReach({
      access,
      tasks,
      rows: useHistoryRows(),
      columnSeen: false,
      automations: { deletedNow: () => false },
    });

    return null;
  }

  const root = createRootRoute();
  const places = createRoute({ getParentRoute: () => root, id: "places" });
  const workspace = createRoute({ getParentRoute: () => places, path: "/$workspace" });
  const agent = createRoute({ getParentRoute: () => workspace, path: "agent/$agentId" });
  const agentIndex = createRoute({ getParentRoute: () => agent, path: "/", component: Probe });
  const task = createRoute({ getParentRoute: () => workspace, path: "task/$taskId" });

  const router = createRouter({
    routeTree: root.addChildren([
      places.addChildren([workspace.addChildren([agent.addChildren([agentIndex]), task])]),
    ]),
    history: createMemoryHistory({ initialEntries: [`/acme/agent/${ARCHIVED.id}/`] }),
  });

  const drawn = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(drawn);

  await act(async () => {
    drawn.render(
      createElement(PanelHostData, {
        client: new QueryClient(),
        taskList: following.collections,
        children: createElement(RouterProvider, { router }),
      }),
    );
    await router.load();
  });

  return () => reach;
}

test("a step back to an archived agent's page stands while its row is still paging in", async () => {
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [] }, { more: true, answered: 0 });
  const reach = await drawnReach(tasksControl({ agentsCarried: true }), following);

  const step = routedPlace(`/acme/agent/${ARCHIVED.id}/`);
  assert.equal(reach()?.reachable(step), true);

  act(() => following.write(2, { tasks: [], taskAgents: [] }));

  assert.equal(reach()?.reachable(step), false);
});

test("an agent's page in another workspace is a step back that lands in its workspace", async () => {
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [] }, { more: true, answered: 0 });

  const tasks = tasksControl({
    agentsCarried: true,
    workspaces: [PERSONAL, ACME],
    workspace: PERSONAL,
  });

  const reach = await drawnReach(tasks, following);
  const step = routedPlace(`/acme/agent/${ARCHIVED.id}/`);

  assert.equal(reach()?.reachable(step), true);
  assert.equal(reach()?.workspaceOf(step), ACME.id);
});

test("a task step in a workspace no longer yours is no step back", async () => {
  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: [] });
  const tasks = tasksControl({ workspaces: [PERSONAL, ACME], workspace: PERSONAL });
  const access = { ...UNREAD_ROUTE_ACCESS, workspaces: [PERSONAL, ACME] };
  const reach = await drawnReach(tasks, following, access);

  assert.equal(reach()?.reachable(routedPlace("/acme/task/STAG-1")), true);
  assert.equal(reach()?.reachable(routedPlace("/gone/task/STAG-1")), false);
});

test("a moved task's earlier step lands in the workspace it is in now", async () => {
  const moved = {
    id: "5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
    workspaceId: ACME.id,
    name: "Moved",
    createdAt: 1,
    updatedAt: 2,
    repository: "acme/relay",
  };

  const following = taskListFollowing();
  following.write(1, { tasks: [moved], taskAgents: [] });
  const tasks = tasksControl({ workspaces: [PERSONAL, ACME], workspace: PERSONAL });
  const reach = await drawnReach(tasks, following);
  const step = taskPlace(`/personal/task/${moved.id}`, { taskId: moved.id });

  assert.equal(reach()?.workspaceOf(step), ACME.id);
});

test("a Manager's thread opened on its page is a step, over a step saved before Manager steps", () => {
  const address = `/acme/agent/${ARCHIVED.id}/`;
  const chat = { view: MANAGER_VIEW.MESSAGES, threads: undefined };
  const thread = { ...chat, threads: { agentId: ARCHIVED.id, itemId: "root" } };

  const standing = (place: Place): KnownSteps => ({
    entries: [{ number: 0, address, place }],
    at: 0,
  });

  const opened = { ...routedPlace(address), manager: thread };
  const onTaskRoute = () => false;

  const fromChat = visitWrite(
    standing({ ...routedPlace(address), manager: chat }),
    opened,
    address,
    undefined,
    false,
    onTaskRoute,
  );

  const fromSaved = visitWrite(
    standing(routedPlace(address)),
    opened,
    address,
    undefined,
    false,
    onTaskRoute,
  );

  assert.equal(fromChat?.kind, STEP_WRITE.PUSH);
  assert.equal(fromSaved?.kind, STEP_WRITE.REPLACE);
});

test("Checks pushed from a phone's pull request is a step, and going up to the page replaces it", () => {
  const address = "/acme/task/STAG-1";
  const tab = changesTab({ repository: "acme/web", number: 7 });
  const page = taskPlace(address, { taskId: "task-1", panel: { open: true, tab } });

  const checks = taskPlace(address, {
    taskId: "task-1",
    panel: { open: true, tab, pushed: PULL_REQUEST_VIEW.CHECKS },
  });

  const from = (place: Place): KnownSteps => ({
    entries: [{ number: 0, address, place }],
    at: 0,
  });

  const pushed = visitWrite(from(page), checks, address, undefined, false, () => true);
  const up = visitWrite(from(checks), page, address, page, false, () => true);

  assert.equal(pushed?.kind, STEP_WRITE.PUSH);
  assert.equal(up?.kind, STEP_WRITE.REPLACE);
});

test("a changed file opened from a phone's list is a step, and the next file takes its place", () => {
  const address = "/acme/task/STAG-1";
  const tab = changesTab({ repository: "acme/web", number: 7 });

  const files = (file?: string) =>
    taskPlace(address, {
      taskId: "task-1",
      panel: { open: true, tab, pushed: PULL_REQUEST_VIEW.FILES, file },
    });

  const write = (from: Place, to: Place) =>
    visitWrite(
      { entries: [{ number: 0, address, place: from }], at: 0 },
      to,
      address,
      undefined,
      false,
      () => true,
    );

  assert.equal(write(files(), files("src/a.ts"))?.kind, STEP_WRITE.PUSH);
  assert.equal(write(files("src/a.ts"), files("src/b.ts"))?.kind, STEP_WRITE.REPLACE);
  assert.equal(write(files("src/a.ts"), files("src/a.ts")), undefined);
});
