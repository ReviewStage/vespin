import type { ListedAgent } from "./agent-wire.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { type DrawnTaskRow, TASK_ORDER, taskTime } from "./task-list-model.js";
import { type TaskTree, type TaskTreeGroup, taskReadsUnread } from "./task-tree-model.js";
import { managerChatUnread } from "./workspace-managers-model.js";

export const UNREAD_HEAD = "Unread";

export const AUTOMATIONS_ROW = "Automations";

export const ADD_TASK = "Add task";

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

export const UNREAD_RUN = {
  ROWS: "rows",
  MANAGER: "manager",
} as const;

export type UnreadRun<Agent> =
  | { readonly kind: typeof UNREAD_RUN.ROWS; readonly rows: readonly DrawnTaskRow[] }
  | { readonly kind: typeof UNREAD_RUN.MANAGER; readonly agent: Agent };

export interface HomeGroups<Agent> {
  readonly unread: readonly UnreadRun<Agent>[];
  readonly tree: TaskTree;
  readonly managers: readonly Agent[];
}

interface CutRows {
  readonly kept: readonly DrawnTaskRow[];
  readonly cut: readonly (readonly DrawnTaskRow[])[];
}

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

function groupLeft(group: TaskTreeGroup, cuts: (readonly DrawnTaskRow[])[]): TaskTreeGroup {
  const { kept, cut } = cutUnread(group.rows);
  cuts.push(...cut);

  return cut.length === 0 ? group : { ...group, rows: kept };
}

function newsAt<Agent extends HomeManager>(entry: UnreadRun<Agent>): number {
  if (entry.kind === UNREAD_RUN.MANAGER) {
    return entry.agent.saidAt ?? agentLastMovedAt(entry.agent);
  }

  const top = entry.rows[0];

  return top === undefined ? 0 : taskTime(top.task, TASK_ORDER.UPDATED);
}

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
