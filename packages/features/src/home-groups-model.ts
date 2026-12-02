/**
 * home-groups-model.ts -- the iOS app's Home: Unread, what has news for the reader, over the Tasks tree's groups, each task and Manager standing once.
 *
 * Home is the Tasks tab turned over in round 4 of the iOS redesign (Nov 28,
 * 2026): an Unread group heads it, then Pinned, Following, the member's
 * sections and the reader's tasks, as the tree stands them (`taskTree`).
 * Unread gathers every task that reads unread (`taskReadsUnread`) and every
 * Manager whose chat said something the reader has not read
 * (`managerChatUnread`), newest news first, and each leaves the group it
 * would stand in, so no row stands twice in one list, as SwiftUI's list
 * picks a row by its id alone. A task moves with every row under it, so a
 * sub-task never stands under the wrong parent; a sub-task with news leaves
 * its parent for Unread on its own. A coder carries no read mark, so only a
 * Manager stands there of the agents.
 *
 * It is the app's hottest list, so it is built once for each tree and list
 * of Managers its screen memoizes it on, and a group no row left keeps its
 * own object, so its rows draw nothing again.
 */

import type { ListedAgent } from "./agent-wire.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { type DrawnTaskRow, TASK_ORDER, taskTime } from "./task-list-model.js";
import { type TaskTree, type TaskTreeGroup, taskReadsUnread } from "./task-tree-model.js";
import { managerChatUnread } from "./workspace-managers-model.js";

/** What heads the group of what has news for the reader. */
export const UNREAD_HEAD = "Unread";

/** What Home's Automations row, atop its groups on an iPhone, is called. */
export const AUTOMATIONS_ROW = "Automations";

/** What a section's last row adds, as Home ends a group with it. */
export const ADD_TASK = "Add task";

/** A Manager as Home reads it: whether its chat reads unread, and when it last moved. */
type HomeManager = Pick<
  ListedAgent,
  | "id"
  | "kind"
  | "saidAt"
  | "readThrough"
  | "markedUnread"
  | "status"
  | "runStartedAt"
  | "settledAt"
  | "createdAt"
>;

/** What a run of Unread holds: task rows standing together, each top row with the rows under it, or one Manager. */
export const UNREAD_RUN = {
  ROWS: "rows",
  MANAGER: "manager",
} as const;

/** A run of Unread: consecutive task rows, or one Manager. */
export type UnreadRun<Agent> =
  | { readonly kind: typeof UNREAD_RUN.ROWS; readonly rows: readonly DrawnTaskRow[] }
  | { readonly kind: typeof UNREAD_RUN.MANAGER; readonly agent: Agent };

/** Home's groups: Unread, newest news first, as runs of task rows and Managers, the tree its rows left, and the Managers with no news, for their own places. */
export interface HomeGroups<Agent> {
  readonly unread: readonly UnreadRun<Agent>[];
  readonly tree: TaskTree;
  readonly managers: readonly Agent[];
}

/** A group's rows parted: those left, and each unread row cut out with the rows under it. */
interface CutRows {
  readonly kept: readonly DrawnTaskRow[];
  readonly cut: readonly (readonly DrawnTaskRow[])[];
}

/**
 * The rows of a group parted into those left and each unread task cut out
 * with every row under it, raised to stand at the top. Note that a parent
 * whose every row under it was cut no longer opens, so it draws no
 * disclosure over nothing.
 */
function cutUnread(rows: readonly DrawnTaskRow[]): CutRows {
  const kept: DrawnTaskRow[] = [];
  const cut: DrawnTaskRow[][] = [];
  let cutting: { readonly depth: number; readonly rows: DrawnTaskRow[] } | undefined;

  for (const row of rows) {
    if (cutting !== undefined && row.depth > cutting.depth) {
      cutting.rows.push({ ...row, depth: row.depth - cutting.depth });
      continue;
    }

    cutting = undefined;

    if (taskReadsUnread(row.task)) {
      cutting = { depth: row.depth, rows: [{ ...row, depth: 0 }] };
      cut.push(cutting.rows);
    } else {
      kept.push(row);
    }
  }

  if (cut.length === 0) return { kept: rows, cut };

  const left = kept.map((row, at) => {
    const under = (kept[at + 1]?.depth ?? 0) > row.depth;

    return row.open === undefined || under ? row : { ...row, open: undefined };
  });

  return { kept: left, cut };
}

/** A group with its unread rows cut out, the same object where none was. */
function groupLeft(group: TaskTreeGroup, cuts: (readonly DrawnTaskRow[])[]): TaskTreeGroup {
  const { kept, cut } = cutUnread(group.rows);
  cuts.push(...cut);

  return cut.length === 0 ? group : { ...group, rows: kept };
}

/** When an entry of Unread last had news: its top task's last change, or the Manager's last word or move. */
function newsAt<Agent extends HomeManager>(entry: UnreadRun<Agent>): number {
  if (entry.kind === UNREAD_RUN.MANAGER) {
    return entry.agent.saidAt ?? agentLastMovedAt(entry.agent);
  }

  const top = entry.rows[0];

  return top === undefined ? 0 : taskTime(top.task, TASK_ORDER.UPDATED);
}

/** Unread's entries, each a task with the rows under it or a Manager, with each stretch of tasks between Managers run together, so a list recycles them as one run. */
function runTogether<Agent>(entries: readonly UnreadRun<Agent>[]): readonly UnreadRun<Agent>[] {
  const runs: UnreadRun<Agent>[] = [];
  let gathering: DrawnTaskRow[] | undefined;

  for (const entry of entries) {
    if (entry.kind === UNREAD_RUN.MANAGER) {
      gathering = undefined;
      runs.push(entry);
    } else if (gathering === undefined) {
      gathering = [...entry.rows];
      runs.push({ kind: UNREAD_RUN.ROWS, rows: gathering });
    } else {
      gathering.push(...entry.rows);
    }
  }

  return runs;
}

/**
 * Home's groups from the Tasks tree and the workspace's Managers: Unread
 * holding every task and Manager with news, newest first, and the tree and
 * Managers they left. Pinned and Following stand nowhere once every row of
 * theirs moved to Unread, and a repository's group is left out, as the tree
 * leaves an empty one out; a member's section stands empty, as the tree
 * keeps an empty section, so it can still be added to.
 */
export function homeGroups<Agent extends HomeManager>(input: {
  readonly tree: TaskTree;
  readonly managers: readonly Agent[];
}): HomeGroups<Agent> {
  const { tree } = input;
  const cuts: (readonly DrawnTaskRow[])[] = [];

  const pinned = tree.pinned === undefined ? undefined : groupLeft(tree.pinned, cuts);
  const following = tree.following === undefined ? undefined : groupLeft(tree.following, cuts);
  const sections = tree.sections.map((group) => groupLeft(group, cuts));
  const tasks = tree.tasks.map((group) => groupLeft(group, cuts));

  const unreadManagers = input.managers.filter(managerChatUnread);
  const managers = input.managers.filter((agent) => !managerChatUnread(agent));

  const entries: readonly UnreadRun<Agent>[] = [
    ...cuts.map((rows) => ({ kind: UNREAD_RUN.ROWS, rows }) as const),
    ...unreadManagers.map((agent) => ({ kind: UNREAD_RUN.MANAGER, agent }) as const),
  ].toSorted((a, b) => newsAt(b) - newsAt(a));

  // Note that a tree no task left stands as the same object, so a screen memoizing on it draws nothing again.
  return {
    unread: runTogether(entries),
    tree:
      cuts.length === 0
        ? tree
        : {
            ...tree,
            pinned: pinned === undefined || pinned.rows.length === 0 ? undefined : pinned,
            following:
              following === undefined || following.rows.length === 0 ? undefined : following,
            sections,
            tasks: tasks.filter((group) => group.rows.length > 0),
          },
    managers: unreadManagers.length === 0 ? input.managers : managers,
  };
}
