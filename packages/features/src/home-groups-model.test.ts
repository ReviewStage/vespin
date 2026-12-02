import { expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS } from "./agent-wire.js";
import { homeGroups, UNREAD_RUN, type UnreadRun } from "./home-groups-model.js";
import { DEFAULT_TASK_LIST_VIEW } from "./task-list-model.js";
import { type TaskTree, taskTree } from "./task-tree-model.js";
import { TASK_STATUS, type TaskSummary } from "./task-wire.js";

/**
 * home-groups-model.test.ts -- Home's Unread gathers every task and Manager
 * with news, newest first, each leaving the group it stood in with the rows
 * under it, so nothing stands twice; a group every row of which left stands
 * nowhere, but for a member's section, which stands empty. Synthetic ids.
 */

const READER = "user-ada";
const WORKSPACE = "workspace-acme";

/** A task of the reader's, last updated at `updatedAt`, read through `readThrough`. */
function task(
  id: string,
  updatedAt: number,
  readThrough: number,
  more: Partial<TaskSummary> = {},
): TaskSummary {
  return {
    id,
    workspaceId: WORKSPACE,
    name: id,
    createdAt: 0,
    updatedAt,
    readThrough,
    repository: "ada/relay",
    status: TASK_STATUS.TODO,
    ownerId: READER,
    createdBy: { userId: READER, name: "Ada Lovelace" },
    assignee: { userId: READER, name: "Ada Lovelace" },
    ...more,
  };
}

/** A Manager that last said something at `saidAt`, read through `readThrough`. */
function manager(id: string, saidAt: number, readThrough: number) {
  return {
    id,
    kind: AGENT_KIND.MANAGER,
    saidAt,
    readThrough,
    status: AGENT_STATUS.COMPLETED,
    createdAt: 0,
  };
}

/** The tree the Tasks tab draws of `tasks`, as the reader left its view. */
function treeOf(tasks: readonly TaskSummary[]): TaskTree {
  return taskTree({
    view: {
      tasks,
      taskSections: {
        sections: [{ id: "section-launch", workspaceId: WORKSPACE, title: "Launch", createdAt: 1 }],
        entries: [{ taskId: "Landing", sectionId: "section-launch", addedAt: 1 }],
        agentEntries: [],
      },
    },
    workspaceId: WORKSPACE,
    readerId: READER,
    noRepository: "No repository",
    tasksHead: "My tasks",
    treeView: DEFAULT_TASK_LIST_VIEW,
  });
}

/** Each group's heading and its rows' names, nested ones indented by their depth. */
function drawn(tree: TaskTree): readonly (readonly string[])[] {
  return [
    ...(tree.pinned === undefined ? [] : [tree.pinned]),
    ...(tree.following === undefined ? [] : [tree.following]),
    ...tree.sections,
    ...tree.tasks,
  ].map((group) => [
    group.title ?? "",
    ...group.rows.map(({ task: each, depth }) => `${"  ".repeat(depth)}${each.name}`),
  ]);
}

/** Unread's entries by name, a task's with the rows under it indented. */
function unreadNamed(unread: readonly UnreadRun<{ readonly id: string }>[]): readonly string[] {
  return unread.flatMap((entry) =>
    entry.kind === UNREAD_RUN.MANAGER
      ? [entry.agent.id]
      : entry.rows.map(({ task: each, depth }) => `${"  ".repeat(depth)}${each.name}`),
  );
}

it("gathers what has news newest first, each leaving its group with the rows under it", () => {
  const home = homeGroups({
    tree: treeOf([
      task("Digest", 40, 10, { pinnedAt: 1 }),
      task("Invites", 50, 50),
      task("Invite copy", 60, 10, { parentTaskId: "Invites" }),
      task("Invite email", 30, 30, { parentTaskId: "Invite copy" }),
      task("Landing", 20, 20),
      task("Usage alerts", 25, 25),
    ]),
    managers: [manager("Release manager", 45, 10), manager("Planner", 70, 70)],
  });

  // Note that "Invites" stays where it was with nothing under it, its unread sub-task gone to Unread with its own child.
  expect(unreadNamed(home.unread)).toEqual([
    "Invite copy",
    "  Invite email",
    "Release manager",
    "Digest",
  ]);
  expect(drawn(home.tree)).toEqual([
    ["Launch", "Landing"],
    ["", "Invites", "Usage alerts"],
  ]);
  expect(home.tree.tasks[0]?.rows[0]?.open).toBeUndefined();
  expect(home.managers.map(({ id }) => id)).toEqual(["Planner"]);
});

it("stands a member's section empty once its every task moved to Unread", () => {
  const home = homeGroups({
    tree: treeOf([task("Landing", 20, 10), task("Usage alerts", 25, 25)]),
    managers: [],
  });

  expect(unreadNamed(home.unread)).toEqual(["Landing"]);
  expect(drawn(home.tree)).toEqual([["Launch"], ["", "Usage alerts"]]);
});
