import { expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import {
  HOME_RUN,
  HOME_TILE,
  type HomeRun,
  homeGroups,
  homePinnedGroup,
  homeRunsCount,
  homeTiles,
} from "./home-groups-model.js";
import { TASK_TREE_GROUP, type TaskTree } from "./task-tree-model.js";
import type { TaskSummary } from "./task-wire.js";

const READ_THROUGH = 10_000;

function task(name: string, rest: Partial<TaskSummary>): TaskSummary {
  return {
    id: `task-${name}`,
    workspaceId: "workspace",
    name,
    createdAt: 100,
    updatedAt: 100,
    repository: null,
    readThrough: READ_THROUGH,
    ...rest,
  };
}

function manager(title: string, rest: Partial<ListedAgent>): ListedAgent {
  return {
    id: `agent-${title}`,
    kind: AGENT_KIND.MANAGER,
    taskId: null,
    model: "claude-opus-5-5",
    effort: "high",
    title,
    createdAt: 100,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: "workspace",
    repository: null,
    readThrough: READ_THROUGH,
    ...rest,
  };
}

function names(runs: readonly HomeRun<ListedAgent>[]): readonly string[] {
  return runs.flatMap((run) =>
    run.kind === HOME_RUN.MANAGER
      ? [run.agent.title ?? ""]
      : run.rows.map((row) => `${"  ".repeat(row.depth)}${row.task.name}`),
  );
}

it("holds pinned tasks and pinned Managers in one pin order, each unread one in Unread instead, and leaves the rest of the Managers to themselves", () => {
  const billing = task("Billing export", { pinnedAt: 30, pinPosition: "a1" });
  const audit = task("Audit log", { parentTaskId: billing.id });
  const usage = task("Usage alerts", { pinnedAt: 20, pinPosition: "a3" });
  const invites = task("Invitations", { pinnedAt: 50, createdAt: 20_000 });

  const tree: TaskTree = {
    pinned: {
      kind: TASK_TREE_GROUP.PINNED,
      key: TASK_TREE_GROUP.PINNED,
      title: "Pinned",
      rows: [
        { task: billing, depth: 0, open: true },
        { task: audit, depth: 1, open: undefined },
        { task: usage, depth: 0, open: undefined },
        { task: invites, depth: 0, open: undefined },
      ],
    },
    following: undefined,
    sections: [],
    tasksHead: "My tasks",
    tasks: [],
  };

  const release = manager("Release manager", {});
  const docs = manager("Docs manager", {});
  const alerts = manager("Alerts manager", { saidAt: 30_000 });
  const triage = manager("Triage manager", {});

  const home = homeGroups({
    tree,
    managers: [release, docs, alerts, triage],
    pins: [
      { agentId: release.id, taskId: null, pinnedAt: 40, pinPosition: "a2" },
      { agentId: docs.id, taskId: null, pinnedAt: 10, pinPosition: "a4" },
      { agentId: alerts.id, taskId: null, pinnedAt: 60 },
    ],
  });

  expect({
    unread: names(home.unread),
    pinned: names(home.pinned),
    managers: home.managers.map((agent) => agent.title ?? ""),
  }).toEqual({
    unread: ["Alerts manager", "Invitations"],
    pinned: ["Billing export", "  Audit log", "Release manager", "Usage alerts", "Docs manager"],
    managers: ["Triage manager"],
  });
});

it("keeps the pinned tasks in the same order whether a pinned Manager among them reads unread or not", () => {
  const loose = task("Loose pin", { pinnedAt: 20 });
  const placed = task("Placed pin", { pinnedAt: 30, pinPosition: "a2" });

  const tree: TaskTree = {
    pinned: {
      kind: TASK_TREE_GROUP.PINNED,
      key: TASK_TREE_GROUP.PINNED,
      title: "Pinned",
      rows: [
        { task: loose, depth: 0, open: undefined },
        { task: placed, depth: 0, open: undefined },
      ],
    },
    following: undefined,
    sections: [],
    tasksHead: "My tasks",
    tasks: [],
  };

  const read = manager("Release manager", {});
  const unread = { ...read, saidAt: 30_000 };
  const pins = [{ agentId: read.id, taskId: null, pinnedAt: 10, pinPosition: "a1" }];

  expect([
    names(homeGroups({ tree, managers: [read], pins }).pinned),
    names(homeGroups({ tree, managers: [unread], pins }).pinned),
  ]).toEqual([
    ["Loose pin", "Release manager", "Placed pin"],
    ["Loose pin", "Placed pin"],
  ]);
});

it("stands Pinned, counting its Managers, where only Managers are pinned", () => {
  const tree: TaskTree = {
    pinned: undefined,
    following: undefined,
    sections: [],
    tasksHead: "My tasks",
    tasks: [],
  };

  const release = manager("Release manager", {});
  const docs = manager("Docs manager", {});

  const home = homeGroups({
    tree,
    managers: [release, docs],
    pins: [
      { agentId: release.id, taskId: null, pinnedAt: 10 },
      { agentId: docs.id, taskId: null, pinnedAt: 20 },
    ],
  });

  expect([homePinnedGroup(home)?.title, homeRunsCount(home.pinned)]).toEqual(["Pinned", 2]);
});

it("draws every tile from the first read, a count left out until its list is read and a known 0 kept as 0", () => {
  const automations = [{ id: "one" }, { id: "two" }];

  expect([
    homeTiles({ catchUp: undefined, drafts: undefined, automations: undefined, tasks: undefined }),
    homeTiles({ catchUp: 0, drafts: 0, automations, tasks: 5 }),
    homeTiles({ catchUp: 6, drafts: 3, automations, tasks: 5 }),
  ]).toEqual([
    [
      { kind: HOME_TILE.CATCH_UP, count: undefined },
      { kind: HOME_TILE.DRAFTS, count: undefined },
      { kind: HOME_TILE.AUTOMATIONS, count: undefined },
      { kind: HOME_TILE.TASKS, count: undefined },
    ],
    [
      { kind: HOME_TILE.CATCH_UP, count: 0 },
      { kind: HOME_TILE.DRAFTS, count: 0 },
      { kind: HOME_TILE.AUTOMATIONS, count: 2 },
      { kind: HOME_TILE.TASKS, count: 5 },
    ],
    [
      { kind: HOME_TILE.CATCH_UP, count: 6 },
      { kind: HOME_TILE.DRAFTS, count: 3 },
      { kind: HOME_TILE.AUTOMATIONS, count: 2 },
      { kind: HOME_TILE.TASKS, count: 5 },
    ],
  ]);
});

it("includes unsent sends in the Drafts & sent tile count", () => {
  const automations = [{ id: "one" }];

  expect([
    homeTiles({ catchUp: 0, drafts: 2, unsent: 1, automations, tasks: 4 }),
    homeTiles({ catchUp: 0, drafts: 0, unsent: 3, automations, tasks: 4 }),
    homeTiles({ catchUp: 0, drafts: undefined, unsent: 3, automations, tasks: 4 }),
  ]).toEqual([
    [
      { kind: HOME_TILE.CATCH_UP, count: 0 },
      { kind: HOME_TILE.DRAFTS, count: 3 },
      { kind: HOME_TILE.AUTOMATIONS, count: 1 },
      { kind: HOME_TILE.TASKS, count: 4 },
    ],
    [
      { kind: HOME_TILE.CATCH_UP, count: 0 },
      { kind: HOME_TILE.DRAFTS, count: 3 },
      { kind: HOME_TILE.AUTOMATIONS, count: 1 },
      { kind: HOME_TILE.TASKS, count: 4 },
    ],
    [
      { kind: HOME_TILE.CATCH_UP, count: 0 },
      { kind: HOME_TILE.DRAFTS, count: undefined },
      { kind: HOME_TILE.AUTOMATIONS, count: 1 },
      { kind: HOME_TILE.TASKS, count: 4 },
    ],
  ]);
});
