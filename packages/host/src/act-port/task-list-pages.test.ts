import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import {
  AGENT_STATUS,
  CHECK_SUMMARY,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  type ListedPullRequest,
  TASK_STATUS,
  type TaskStatus,
  type TaskSummary,
} from "@repo/features/task-wire";
import { TASKS_READ, type TaskListParts, type TasksRead } from "@repo/features/tasks-view";
import { Context } from "effect";
import type { AppStateSnapshot, TaskListDelivery } from "../app-state.js";
import { AppStateStore, initialAppState } from "../client/app-state-store.js";
import { PUSH } from "../contract/index.js";
import { runModeFor } from "../run-mode.js";
import { type TaskListFollowing, taskListFollowing } from "../task-list-following.js";
import { WindowPushes } from "./push-procedures.js";

const RUN = {
  launch: { profile: "idle", captureMode: false, fixtureMode: false },
  runMode: runModeFor({ capture: false, fixture: false }),
  appVersion: "1.2.3",
  packaged: true,
  platform: "darwin",
} as const;

const WINDOW = "window";

const WORKSPACE = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";

function task(id: string, status: TaskStatus): TaskSummary {
  return {
    id,
    workspaceId: WORKSPACE,
    name: id,
    createdAt: 1,
    updatedAt: 1,
    repository: null,
    status,
  };
}

function agent(id: string, taskId: string | null, archivedAt?: number): ListedAgent {
  return {
    id,
    taskId,
    model: "claude-opus-5-5",
    effort: "high",
    title: id,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: WORKSPACE,
    repository: null,
    startedBy: { userId: "user", name: "Reader" },
    ...(archivedAt === undefined ? undefined : { archivedAt }),
  };
}

function pullRequestOf(listed: ListedAgent): ListedPullRequest {
  const pullRequest = {
    number: 1,
    title: listed.id,
    url: "https://example.com/pull/1",
    state: PULL_REQUEST_STATE.OPEN,
    checks: CHECK_SUMMARY.NONE,
    additions: 0,
    deletions: 0,
    changedFiles: 0,
  };

  return {
    agentId: listed.id,
    taskId: listed.taskId ?? "",
    pullRequest,
    pullRequests: [pullRequest],
  };
}

const OPEN = task("open", TASK_STATUS.TODO);
const DONE = task("done", TASK_STATUS.DONE);
const AT_WORK = agent("at-work", OPEN.id);
const ARCHIVED_ON_OPEN = agent("archived-on-open", OPEN.id, 5);
const LEFT_ON_DONE = agent("left-on-done", DONE.id);
const ARCHIVED_ON_DONE = agent("archived-on-done", DONE.id, 4);
const ARCHIVED_ALONE = agent("archived-alone", null, 3);

const LIST: TaskListParts = {
  tasks: [OPEN, DONE],
  taskAgents: [AT_WORK, ARCHIVED_ON_OPEN, LEFT_ON_DONE, ARCHIVED_ON_DONE, ARCHIVED_ALONE],
  agentPullRequests: [pullRequestOf(ARCHIVED_ON_OPEN), pullRequestOf(ARCHIVED_ON_DONE)],
};

interface Window {
  readonly following: TaskListFollowing;
  readonly painted: () => void;
  readonly heard: () => Promise<TaskListDelivery>;
}

function listAt(app: AppStateStore, listStatus: TasksRead, list: TaskListParts): void {
  app.update({ tasks: { ...app.snapshot().tasks, listStatus } }, list);
}

function appAt(listStatus: TasksRead, list: TaskListParts): AppStateStore {
  const app = new AppStateStore(initialAppState(RUN, true, []), Context.empty());
  listAt(app, listStatus, list);

  return app;
}

function loadedApp(): AppStateStore {
  return appAt(TASKS_READ.READY, LIST);
}

function documentOf(app: AppStateStore): AppStateSnapshot {
  return { ...app.snapshot(), window: { fullScreen: false } };
}

function openWindow(
  pushes: WindowPushes<string>,
  app: AppStateStore,
): Window & {
  readonly moved: () => Promise<TaskListDelivery>;
} {
  const stream = pushes.stream(WINDOW, undefined);
  let paints: (() => void)[] = [];

  const following = taskListFollowing({
    page: (ask) => pushes.askPage(WINDOW, ask),
    want: (ask, wanted) => pushes.wantRows(WINDOW, ask, wanted),
    afterPaint: (then) => {
      paints.push(then);

      return () => undefined;
    },
  });

  const document = documentOf(app);
  const read = pushes.readWhole(WINDOW, document, app.taskList());
  following.write(document.version, read.parts, read);
  following.loaded(true);

  const heard = async (): Promise<TaskListDelivery> => {
    const pushed = await stream.next();
    assert.equal(pushed.done, false);
    assert.equal(pushed.value.push, PUSH.APP_STATE);

    const delivery =
      pushed.value.push === PUSH.APP_STATE ? pushed.value.payload.taskList : undefined;

    assert.ok(delivery !== undefined);
    following.deliver(delivery);

    return delivery;
  };

  const painted = (): void => {
    const waiting = paints;
    paints = [];

    for (const then of waiting) then();
  };

  const moved = (): Promise<TaskListDelivery> => {
    pushes.pushState(WINDOW, documentOf(app), app.taskList());

    return heard();
  };

  return { following, painted, heard, moved };
}

function idsOf(rows: Iterable<{ readonly id: string }>): readonly string[] {
  return [...rows].map((row) => row.id).toSorted();
}

function agentRowsIn(delivery: TaskListDelivery): readonly object[] {
  return (delivery.moved ?? []).flatMap((move) =>
    "rows" in move && move.key[0] === "taskAgents" ? move.rows : [],
  );
}

it("a window draws open work whole at once, and pages bring only archived agents of settled work until its list is main's", async () => {
  const app = loadedApp();
  const window = openWindow(new WindowPushes<string>(), app);
  const { collections } = window.following;

  assert.deepEqual(
    idsOf(collections.agents.values()),
    idsOf([AT_WORK, ARCHIVED_ON_OPEN, LEFT_ON_DONE]),
  );

  assert.deepEqual([...collections.agentPullRequests.keys()], [ARCHIVED_ON_OPEN.id]);
  assert.deepEqual(idsOf(collections.tasks.values()), idsOf(LIST.tasks));
  assert.equal(collections.paging.complete(), false);

  window.painted();
  const page = await window.heard();

  assert.deepEqual(agentRowsIn(page), [ARCHIVED_ON_DONE, ARCHIVED_ALONE]);
  assert.equal(collections.paging.complete(), true);
  assert.deepEqual(idsOf(collections.agents.values()), idsOf(LIST.taskAgents ?? []));
  assert.deepEqual(
    [...collections.agentPullRequests.keys()].toSorted(),
    [ARCHIVED_ON_OPEN.id, ARCHIVED_ON_DONE.id].toSorted(),
  );
});

it("an archived agent asked for by id lands before any page, and one that does not exist is answered without rows", async () => {
  const app = loadedApp();
  const window = openWindow(new WindowPushes<string>(), app);
  const { paging, agents } = window.following.collections;

  const ask = paging.want({ agentIds: [ARCHIVED_ALONE.id, "never-was"], agentsOfTasks: [] });
  await window.heard();

  assert.equal(paging.answered(), ask);
  assert.ok(agents.get(ARCHIVED_ALONE.id) !== undefined);
  assert.equal(agents.get(ARCHIVED_ON_DONE.id), undefined);
  assert.equal(paging.complete(), false);

  const taskAsk = paging.want({ agentIds: [], agentsOfTasks: [DONE.id] });
  await window.heard();

  assert.equal(paging.answered(), taskAsk);
  assert.ok(agents.get(ARCHIVED_ON_DONE.id) !== undefined);
});

it("an agent asked for by id before the list is read lands once it is", async () => {
  const app = appAt(TASKS_READ.READING, { tasks: [] });
  const window = openWindow(new WindowPushes<string>(), app);
  const { paging, agents } = window.following.collections;

  const ask = paging.want({ agentIds: [ARCHIVED_ALONE.id], agentsOfTasks: [] });
  listAt(app, TASKS_READ.READING, { tasks: [OPEN] });
  await window.moved();

  assert.equal(paging.answered() < ask, true);

  listAt(app, TASKS_READ.READY, LIST);
  await window.moved();

  assert.equal(paging.answered(), ask);
  assert.equal(agents.get(ARCHIVED_ALONE.id)?.id, ARCHIVED_ALONE.id);
});

it("a list read again after the account changed pages its archived agents in again", async () => {
  const app = loadedApp();
  const window = openWindow(new WindowPushes<string>(), app);
  const { collections } = window.following;

  window.painted();
  await window.heard();
  assert.equal(collections.paging.complete(), true);

  listAt(app, TASKS_READ.IDLE, { tasks: [] });
  await window.moved();
  listAt(app, TASKS_READ.READY, LIST);
  await window.moved();

  assert.equal(collections.paging.complete(), false);
  assert.equal(collections.agents.get(ARCHIVED_ALONE.id), undefined);
});
