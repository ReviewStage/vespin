import { agentAtWork } from "./agent-status.js";
import type { ListedAgent } from "./agent-wire.js";

export const WORK_SECTION = {
  IN_PROGRESS: "in-progress",
  WAITING: "waiting",
} as const;

export type WorkSectionKind = (typeof WORK_SECTION)[keyof typeof WORK_SECTION];

export const WORK_SECTION_HEAD = {
  [WORK_SECTION.IN_PROGRESS]: "In progress",
  [WORK_SECTION.WAITING]: "Waiting",
} as const satisfies Record<WorkSectionKind, string>;

export function agentAwaitsApproval(agent: Pick<ListedAgent, "pendingApprovals">): boolean {
  return (agent.pendingApprovals ?? []).length > 0;
}

export function agentWorking(agent: Pick<ListedAgent, "status" | "pendingApprovals">): boolean {
  return agentAtWork(agent.status) && !agentAwaitsApproval(agent);
}

export interface AgentWork {
  readonly working: boolean;
  readonly asking: boolean;
}

export function agentWork(
  agent: Pick<ListedAgent, "id" | "status" | "pendingApprovals">,
  asks: ReadonlySet<string>,
): AgentWork {
  return {
    working: agentWorking(agent),
    asking: agentAwaitsApproval(agent) || asks.has(agent.id),
  };
}

type WorkAgent = Pick<ListedAgent, "id" | "taskId">;

export interface WorkTask<Agent> {
  readonly taskId: string | undefined;
  readonly lead: Agent;
  readonly agents: readonly Agent[];
}

export interface WorkManager<Agent> {
  readonly manager: Agent;
  readonly repeats: boolean;
  readonly tasks: readonly WorkTask<Agent>[];
}

export interface WorkSection<Agent> {
  readonly kind: WorkSectionKind;
  readonly managers: readonly WorkManager<Agent>[];
  readonly unmanaged: readonly WorkTask<Agent>[];
  readonly count: number;
}

export interface SidebarWork<Agent> {
  readonly inProgress: WorkSection<Agent>;
  readonly waiting: WorkSection<Agent>;
}

interface GatheredTask<Agent> {
  readonly managerId: string | undefined;
  readonly taskId: string | undefined;
  readonly agents: [Agent, ...Agent[]];
}

function gatheredTasks<Agent extends WorkAgent>(
  groups: readonly (readonly [string | undefined, readonly Agent[]])[],
  taskListed: (taskId: string) => boolean,
): readonly GatheredTask<Agent>[] {
  const byTask = new Map<string, GatheredTask<Agent>>();
  const gathered: GatheredTask<Agent>[] = [];

  for (const [managerId, agents] of groups) {
    for (const agent of agents) {
      const taskId = agent.taskId !== null && taskListed(agent.taskId) ? agent.taskId : undefined;
      const known = taskId === undefined ? undefined : byTask.get(taskId);

      if (known !== undefined) {
        known.agents.push(agent);
        continue;
      }

      const task: GatheredTask<Agent> = { managerId, taskId, agents: [agent] };
      gathered.push(task);

      if (taskId !== undefined) byTask.set(taskId, task);
    }
  }

  return gathered;
}

function workSection<Agent>(
  kind: WorkSectionKind,
  managers: readonly WorkManager<Agent>[],
  unmanaged: readonly WorkTask<Agent>[],
): WorkSection<Agent> {
  const count = managers.reduce((sum, { tasks }) => sum + Math.max(tasks.length, 1), 0);

  return { kind, managers, unmanaged, count: count + unmanaged.length };
}

export function sidebarWork<Agent extends WorkAgent>(input: {
  readonly chief: Agent | undefined;
  readonly managers: readonly Agent[];
  readonly byManager: ReadonlyMap<string, readonly Agent[]>;
  readonly other: readonly Agent[];
  readonly everyone: readonly Agent[];
  readonly taskListed: (taskId: string) => boolean;
  readonly workOf: (agent: Agent) => AgentWork;
}): SidebarWork<Agent> {
  const { chief, byManager, workOf } = input;
  const managers = chief === undefined ? input.managers : [chief, ...input.managers];

  const gathered = gatheredTasks<Agent>(
    [
      ...managers.map((manager) => [manager.id, byManager.get(manager.id) ?? []] as const),
      [undefined, input.other],
    ],
    input.taskListed,
  );

  const askingTasks = new Set(
    input.everyone.filter((agent) => workOf(agent).asking).map(({ taskId }) => taskId),
  );

  const atWork = new Map<string | undefined, WorkTask<Agent>[]>();
  const resting = new Map<string | undefined, WorkTask<Agent>[]>();

  for (const { managerId, taskId, agents } of gathered) {
    const busy = agents.find((agent) => workOf(agent).working);
    const asks = taskId === undefined ? workOf(agents[0]).asking : askingTasks.has(taskId);
    const side = busy === undefined || asks ? resting : atWork;
    const task = { taskId, lead: busy ?? agents[0], agents };
    const held = side.get(managerId);

    if (held === undefined) side.set(managerId, [task]);
    else held.push(task);
  }

  const inProgress: WorkManager<Agent>[] = [];
  const waiting: WorkManager<Agent>[] = [];

  for (const manager of managers) {
    const onTop = manager === chief;
    const busy = atWork.get(manager.id) ?? [];
    const rest = resting.get(manager.id) ?? [];
    const works = busy.length > 0 || (!onTop && workOf(manager).working);

    if (works) inProgress.push({ manager, repeats: onTop, tasks: busy });

    if (rest.length > 0 || (!works && !onTop)) {
      waiting.push({ manager, repeats: works || onTop, tasks: rest });
    }
  }

  return {
    inProgress: workSection(WORK_SECTION.IN_PROGRESS, inProgress, atWork.get(undefined) ?? []),
    waiting: workSection(WORK_SECTION.WAITING, waiting, resting.get(undefined) ?? []),
  };
}

export const WORK_ROW = {
  MANAGER: "manager",
  TASK: "task",
  AGENT: "agent",
} as const;

export type WorkRow<Agent> = { readonly key: string; readonly depth: number } & (
  | {
      readonly kind: typeof WORK_ROW.MANAGER;
      readonly agent: Agent;
      readonly repeats: boolean;
      readonly tasks: number;
      readonly open: boolean;
    }
  | {
      readonly kind: typeof WORK_ROW.TASK;
      readonly taskId: string;
      readonly agent: Agent;
      readonly agents: readonly Agent[];
      readonly open: boolean;
    }
  | {
      readonly kind: typeof WORK_ROW.AGENT;
      readonly agent: Agent;
      readonly taskId: string | undefined;
    }
);

export interface WorkFolds {
  readonly sectionOpen: (section: WorkSectionKind) => boolean;
  readonly managerOpen: (section: WorkSectionKind, managerId: string) => boolean;
  readonly taskOpen: (taskId: string) => boolean;
}

function taskRows<Agent extends WorkAgent>(
  task: WorkTask<Agent>,
  depth: number,
  folds: WorkFolds,
): readonly WorkRow<Agent>[] {
  const { taskId, lead, agents } = task;

  if (taskId === undefined || agents.length === 1) {
    return [{ kind: WORK_ROW.AGENT, key: lead.id, depth, agent: lead, taskId }];
  }

  const open = folds.taskOpen(taskId);

  const row: WorkRow<Agent> = {
    kind: WORK_ROW.TASK,
    key: taskId,
    depth,
    taskId,
    agent: lead,
    agents,
    open,
  };

  if (!open) return [row];

  return [
    row,
    ...agents.map(
      (agent): WorkRow<Agent> => ({
        kind: WORK_ROW.AGENT,
        key: agent.id,
        depth: depth + 1,
        agent,
        taskId: undefined,
      }),
    ),
  ];
}

export function workRows<Agent extends WorkAgent>(
  section: WorkSection<Agent>,
  folds: WorkFolds,
  shown: string | undefined,
): readonly WorkRow<Agent>[] {
  const { kind } = section;
  const sectionOpen = folds.sectionOpen(kind);
  const holds = ({ agents }: WorkTask<Agent>) => agents.some((agent) => agent.id === shown);

  const drawn = (tasks: readonly WorkTask<Agent>[], open: boolean, depth: number) =>
    (open ? tasks : tasks.filter(holds)).flatMap((task) => taskRows(task, depth, folds));

  const managed = section.managers.flatMap(({ manager, repeats, tasks }): WorkRow<Agent>[] => {
    const open = folds.managerOpen(kind, manager.id);
    const under = drawn(tasks, sectionOpen && open, 1);

    if (!sectionOpen && under.length === 0 && (repeats || manager.id !== shown)) return [];

    return [
      {
        kind: WORK_ROW.MANAGER,
        key: repeats ? `${kind}:${manager.id}` : manager.id,
        depth: 0,
        agent: manager,
        repeats,
        tasks: tasks.length,
        open,
      },
      ...under,
    ];
  });

  return [...managed, ...drawn(section.unmanaged, sectionOpen, 0)];
}

export function workAgentsDrawn<Agent extends WorkAgent>(
  rows: readonly WorkRow<Agent>[],
): readonly Agent[] {
  return rows.flatMap((row) => (row.kind === WORK_ROW.TASK && row.open ? [] : [row.agent]));
}

export function walkedOnce<Agent extends Pick<WorkAgent, "id">>(
  agents: readonly Agent[],
): readonly Agent[] {
  return [...new Map(agents.map((agent) => [agent.id, agent])).values()];
}

export function foldedTaskLeads<Agent extends WorkAgent>(
  rows: readonly WorkRow<Agent>[],
): ReadonlyMap<string, string> {
  return new Map(
    rows.flatMap((row) =>
      row.kind === WORK_ROW.TASK && !row.open
        ? row.agents.map(({ id }) => [id, row.agent.id] as const)
        : [],
    ),
  );
}

export function workAgentIds<Agent extends WorkAgent>(
  section: WorkSection<Agent>,
): readonly string[] {
  return [
    ...section.managers.flatMap(({ manager, tasks }) => [
      manager.id,
      ...tasks.flatMap(({ agents }) => agents.map(({ id }) => id)),
    ]),
    ...section.unmanaged.flatMap(({ agents }) => agents.map(({ id }) => id)),
  ];
}
