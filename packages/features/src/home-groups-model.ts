import type { ListedAgent } from "./agent-wire.js";
import type { AutomationSummary } from "./automation-wire.js";
import type { LaterStanding } from "./later-model.js";
import { inPinOrder, type PinPlace } from "./pin-order.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { type DrawnTaskRow, TASK_ORDER, taskTime } from "./task-list-model.js";
import { type TaskTree, type TaskTreeGroup, taskReadsUnread } from "./task-tree-model.js";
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
  LATER: "later",
  AUTOMATIONS: "automations",
} as const;

type HomeTileKind = (typeof HOME_TILE)[keyof typeof HOME_TILE];

export interface HomeTile {
  readonly kind: HomeTileKind;
  readonly count: number | undefined;
}

interface CutRows {
  readonly kept: readonly DrawnTaskRow[];
  readonly cut: readonly (readonly DrawnTaskRow[])[];
}

interface PlacedRun<Agent> {
  readonly run: HomeRun<Agent>;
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

function pinnedBranches<Agent>(rows: readonly DrawnTaskRow[]): readonly PlacedRun<Agent>[] {
  const branches: { readonly place: PinPlace; readonly rows: DrawnTaskRow[] }[] = [];

  for (const row of rows) {
    const open = branches.at(-1);

    if (row.depth > 0 && open !== undefined) {
      open.rows.push(row);
      continue;
    }

    const { pinPosition, pinnedAt } = row.task;
    branches.push({ place: { position: pinPosition, at: pinnedAt ?? 0 }, rows: [row] });
  }

  return branches.map(({ place, rows: branch }) => ({
    run: { kind: HOME_RUN.ROWS, rows: branch },
    place,
  }));
}

function pinnedRuns<Agent extends HomeManager>(
  group: TaskTreeGroup | undefined,
  managers: readonly PinnedManager<Agent>[],
): readonly HomeRun<Agent>[] {
  const placed: readonly PlacedRun<Agent>[] = [
    ...pinnedBranches<Agent>(group?.rows ?? []),
    ...managers.map(({ agent, place }) => ({
      run: { kind: HOME_RUN.MANAGER, agent } as const,
      place,
    })),
  ];

  return runTogether(inPinOrder(placed, (each) => each.place).map((each) => each.run));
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
  const pinnedManagers = pinnedManagersOf(readManagers, input.pins);
  const pinnedIds = new Set(pinnedManagers.map(({ agent }) => agent.id));

  const entries: readonly HomeRun<Agent>[] = [
    ...cuts.map((rows) => ({ kind: HOME_RUN.ROWS, rows }) as const),
    ...unreadManagers.map((agent) => ({ kind: HOME_RUN.MANAGER, agent }) as const),
  ].toSorted((a, b) => newsAt(b) - newsAt(a));

  const pinnedLeft = emptyLeft(pinned);

  return {
    unread: runTogether(entries),
    pinned: pinnedRuns(pinnedLeft, pinnedManagers),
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

export function homeTiles(input: {
  readonly catchUp?: number;
  readonly later: readonly LaterStanding[] | undefined;
  readonly automations: readonly Pick<AutomationSummary, "id">[] | undefined;
}): readonly HomeTile[] {
  const { catchUp = 0, later, automations } = input;

  return [
    ...(catchUp > 0 ? [{ kind: HOME_TILE.CATCH_UP, count: catchUp }] : []),
    {
      kind: HOME_TILE.LATER,
      count: later?.filter((item) => item.completedAt === null).length,
    },
    { kind: HOME_TILE.AUTOMATIONS, count: automations?.length },
  ];
}
