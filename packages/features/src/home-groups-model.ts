import type { ListedAgent } from "./agent-wire.js";
import type { AutomationSummary } from "./automation-wire.js";
import { inPinOrder, type PinPlace } from "./pin-order.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { type DrawnTaskRow, TASK_ORDER, taskTime } from "./task-list-model.js";
import {
  pinnedTreeGroup,
  type TaskTree,
  type TaskTreeGroup,
  taskReadsUnread,
} from "./task-tree-model.js";
import type { TaskAgentPin } from "./task-wire.js";
import {
  managerChatUnread,
  type PinnedManager,
  pinnedManagersOf,
} from "./workspace-managers-model.js";

export const UNREAD_HEAD = "Unread";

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

export const HOME_RUN = {
  ROWS: "rows",
  MANAGER: "manager",
} as const;

export type HomeRun<Agent> =
  | { readonly kind: typeof HOME_RUN.ROWS; readonly rows: readonly DrawnTaskRow[] }
  | { readonly kind: typeof HOME_RUN.MANAGER; readonly agent: Agent };

export interface HomeGroups<Agent> {
  readonly unread: readonly HomeRun<Agent>[];
  readonly pinned: readonly HomeRun<Agent>[];
  readonly tree: TaskTree;
  readonly managers: readonly Agent[];
}

export const HOME_TILE = {
  CATCH_UP: "catch-up",
  DRAFTS: "drafts",
  AUTOMATIONS: "automations",
  TASKS: "tasks",
} as const;

type HomeTileKind = (typeof HOME_TILE)[keyof typeof HOME_TILE];

export interface HomeTile {
  readonly kind: HomeTileKind;
  readonly count: number | undefined;
  readonly failed?: number | undefined;
}

interface CutRows {
  readonly kept: readonly DrawnTaskRow[];
  readonly cut: readonly (readonly DrawnTaskRow[])[];
}

interface PinnedRun<Agent> {
  readonly id: string;
  readonly run: HomeRun<Agent>;
}

interface Pin {
  readonly id: string;
  readonly place: PinPlace;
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

function newsAt<Agent extends HomeManager>(entry: HomeRun<Agent>): number {
  if (entry.kind === HOME_RUN.MANAGER) {
    return entry.agent.saidAt ?? agentLastMovedAt(entry.agent);
  }

  const top = entry.rows[0];

  return top === undefined ? 0 : taskTime(top.task, TASK_ORDER.UPDATED);
}

function runTogether<Agent>(entries: readonly HomeRun<Agent>[]): readonly HomeRun<Agent>[] {
  const runs: HomeRun<Agent>[] = [];
  let gathering: DrawnTaskRow[] | undefined;

  for (const entry of entries) {
    if (entry.kind === HOME_RUN.MANAGER) {
      gathering = undefined;
      runs.push(entry);
    } else if (gathering === undefined) {
      gathering = [...entry.rows];
      runs.push({ kind: HOME_RUN.ROWS, rows: gathering });
    } else {
      gathering.push(...entry.rows);
    }
  }

  return runs;
}

function pinnedBranches<Agent>(rows: readonly DrawnTaskRow[]): readonly PinnedRun<Agent>[] {
  const branches: { readonly id: string; readonly rows: DrawnTaskRow[] }[] = [];

  for (const row of rows) {
    const open = branches.at(-1);

    if (row.depth > 0 && open !== undefined) open.rows.push(row);
    else branches.push({ id: row.task.id, rows: [row] });
  }

  return branches.map(({ id, rows: branch }) => ({
    id,
    run: { kind: HOME_RUN.ROWS, rows: branch },
  }));
}

function pinRanks<Agent extends HomeManager>(
  group: TaskTreeGroup | undefined,
  managers: readonly PinnedManager<Agent>[],
): ReadonlyMap<string, number> {
  const pins: readonly Pin[] = [
    ...(group?.rows ?? []).flatMap(({ task, depth }) =>
      depth === 0
        ? [{ id: task.id, place: { position: task.pinPosition, at: task.pinnedAt ?? 0 } }]
        : [],
    ),
    ...managers.map(({ agent, place }) => ({ id: agent.id, place })),
  ];

  return new Map(inPinOrder(pins, (pin) => pin.place).map((pin, at) => [pin.id, at]));
}

function pinnedRuns<Agent extends HomeManager>(
  group: TaskTreeGroup | undefined,
  managers: readonly PinnedManager<Agent>[],
  ranks: ReadonlyMap<string, number>,
): readonly HomeRun<Agent>[] {
  const runs: readonly PinnedRun<Agent>[] = [
    ...pinnedBranches<Agent>(group?.rows ?? []),
    ...managers.map(({ agent }) => ({
      id: agent.id,
      run: { kind: HOME_RUN.MANAGER, agent } as const,
    })),
  ];

  const rank = (each: PinnedRun<Agent>) => ranks.get(each.id) ?? ranks.size;

  return runTogether(runs.toSorted((a, b) => rank(a) - rank(b)).map((each) => each.run));
}

function emptyLeft(group: TaskTreeGroup | undefined): TaskTreeGroup | undefined {
  return group === undefined || group.rows.length === 0 ? undefined : group;
}

export function homeGroups<Agent extends HomeManager>(input: {
  readonly tree: TaskTree;
  readonly managers: readonly Agent[];
  readonly pins: readonly TaskAgentPin[];
}): HomeGroups<Agent> {
  const { tree } = input;
  const cuts: (readonly DrawnTaskRow[])[] = [];

  const pinned = tree.pinned === undefined ? undefined : groupLeft(tree.pinned, cuts);
  const following = tree.following === undefined ? undefined : groupLeft(tree.following, cuts);
  const sections = tree.sections.map((group) => groupLeft(group, cuts));
  const tasks = tree.tasks.map((group) => groupLeft(group, cuts));

  const unreadManagers = input.managers.filter(managerChatUnread);
  const readManagers = input.managers.filter((agent) => !managerChatUnread(agent));
  const everyPinnedManager = pinnedManagersOf(input.managers, input.pins);
  const ranks = pinRanks(tree.pinned, everyPinnedManager);
  const pinnedManagers = everyPinnedManager.filter(({ agent }) => !managerChatUnread(agent));
  const pinnedIds = new Set(pinnedManagers.map(({ agent }) => agent.id));

  const entries: readonly HomeRun<Agent>[] = [
    ...cuts.map((rows) => ({ kind: HOME_RUN.ROWS, rows }) as const),
    ...unreadManagers.map((agent) => ({ kind: HOME_RUN.MANAGER, agent }) as const),
  ].toSorted((a, b) => newsAt(b) - newsAt(a));

  const pinnedLeft = emptyLeft(pinned);

  return {
    unread: runTogether(entries),
    pinned: pinnedRuns(pinnedLeft, pinnedManagers, ranks),
    tree:
      cuts.length === 0
        ? tree
        : {
            ...tree,
            pinned: pinnedLeft,
            following: emptyLeft(following),
            sections,
            tasks: tasks.filter((group) => group.rows.length > 0),
          },
    managers: readManagers.filter((agent) => !pinnedIds.has(agent.id)),
  };
}

export function homeRunsCount<Agent>(runs: readonly HomeRun<Agent>[]): number {
  return runs.reduce((sum, run) => sum + (run.kind === HOME_RUN.MANAGER ? 1 : run.rows.length), 0);
}

export function homeRunManagers<Agent>(runs: readonly HomeRun<Agent>[]): readonly Agent[] {
  return runs.flatMap((run) => (run.kind === HOME_RUN.MANAGER ? [run.agent] : []));
}

export function homePinnedGroup<Agent>(home: HomeGroups<Agent>): TaskTreeGroup | undefined {
  return home.tree.pinned ?? (home.pinned.length === 0 ? undefined : pinnedTreeGroup([]));
}

export function homeTiles(input: {
  readonly catchUp?: number;
  readonly drafts?: number | undefined;
  readonly unsentFailed?: number | undefined;
  readonly unsentQueued?: number | undefined;
  readonly automations: readonly Pick<AutomationSummary, "id">[] | undefined;
  readonly tasks?: number | undefined;
}): readonly HomeTile[] {
  const { catchUp = 0, drafts, unsentFailed = 0, unsentQueued = 0, automations, tasks } = input;
  const showDrafts = drafts !== undefined || unsentFailed > 0 || unsentQueued > 0;
  const draftsCount = (drafts ?? 0) + unsentQueued;

  return [
    ...(catchUp > 0 ? [{ kind: HOME_TILE.CATCH_UP, count: catchUp }] : []),
    ...(showDrafts
      ? [
          {
            kind: HOME_TILE.DRAFTS,
            count: draftsCount,
            ...(unsentFailed > 0 ? { failed: unsentFailed } : undefined),
          },
        ]
      : []),
    { kind: HOME_TILE.AUTOMATIONS, count: automations?.length },
    { kind: HOME_TILE.TASKS, count: tasks },
  ];
}
