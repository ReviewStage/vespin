import { TURN_STATUS } from "@repo/wire";
import { AGENT_KIND, type ListedAgent } from "./agent-wire.js";
import {
  LIVE_ACTIVITY_BOUNDS,
  LIVE_ACTIVITY_LONGEST_TURN_MS,
  type LiveActivityAgent,
  type LiveActivityContentState,
  type LiveActivityManager,
  liveActivityTitle,
} from "./live-activity-wire.js";
import type { ManagerFace } from "./manager-face.js";
import { managerOfAgent } from "./manager-of-agent.js";
import { agentName, providerOf } from "./model-label.js";
import type { TaskSummary } from "./task-wire.js";

type ManagedTask = Pick<TaskSummary, "id" | "manager">;

export interface RunningAgent {
  readonly agent: ListedAgent;
  readonly startedAt: number;
}

export function runningAgentsOf(
  agents: readonly ListedAgent[],
  now: number,
): readonly RunningAgent[] {
  return agents
    .flatMap((agent): RunningAgent[] => {
      const { turn, turnStartedAt } = agent;

      if (turn === undefined) return [];
      const startedAt = turnStartedAt ?? turn.queuedAt;

      const started =
        turn.status === TURN_STATUS.RUNNING ||
        (turn.status === TURN_STATUS.PAUSED && turnStartedAt !== undefined);

      return started && now - startedAt < LIVE_ACTIVITY_LONGEST_TURN_MS
        ? [{ agent, startedAt }]
        : [];
    })
    .sort((a, b) => b.startedAt - a.startedAt);
}

function rowOf({ agent, startedAt }: RunningAgent): LiveActivityAgent {
  const harness = providerOf(agent.model);

  return {
    id: agent.id,
    title: liveActivityTitle(agentName(agent)),
    startedAt,
    ...(harness === undefined ? undefined : { harness }),
  };
}

interface RunningUnder {
  readonly id: string;
  readonly name: string;
  readonly face: ManagerFace;
  readonly agents: RunningAgent[];
  working: number;
}

function managerRowsOf(
  running: readonly RunningAgent[],
  tasks: readonly ManagedTask[],
  managers: readonly ListedAgent[],
): Pick<LiveActivityContentState, "managers" | "unmanaged"> {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const named = new Map<string, { readonly name: string; readonly face: ManagerFace }>();

  for (const { manager } of tasks) {
    if (manager !== undefined) named.set(manager.agentId, manager);
  }

  for (const agent of managers) {
    if (agent.kind === AGENT_KIND.MANAGER && agent.face !== undefined)
      named.set(agent.id, { name: agentName(agent), face: agent.face });
  }

  const managerIds = new Set(named.keys());
  const under = new Map<string, RunningUnder>();
  const loose: RunningAgent[] = [];

  for (const each of running) {
    const { agent } = each;

    const id =
      agent.kind === AGENT_KIND.MANAGER ? agent.id : managerOfAgent(agent, taskById, managerIds);

    const manager = id === undefined ? undefined : named.get(id);

    if (id === undefined || manager === undefined) {
      loose.push(each);
      continue;
    }

    const row = under.get(id) ?? { id, ...manager, agents: [], working: 0 };
    under.set(id, row);
    row.working += 1;

    if (agent.id !== id) row.agents.push(each);
  }

  const rows = [...under.values()]
    .sort((a, b) => b.working - a.working)
    .slice(0, LIVE_ACTIVITY_BOUNDS.MAX_ROWS);

  if (rows.length === 0) return {};

  return {
    managers: rows.map(({ id, name, face, working, agents }, at): LiveActivityManager => {
      const row = { id, name: liveActivityTitle(name), face, working };

      if (at > 0) return row;
      const listed = agents.slice(0, LIVE_ACTIVITY_BOUNDS.MAX_MANAGER_AGENTS).map(rowOf);

      return { ...row, agents: listed, unlisted: agents.length - listed.length };
    }),
    unmanaged: loose
      .slice(
        0,
        Math.min(LIVE_ACTIVITY_BOUNDS.MAX_ROWS - rows.length, LIVE_ACTIVITY_BOUNDS.MAX_AGENTS),
      )
      .map(rowOf),
  };
}

export function liveActivityStateOf(held: {
  readonly running: readonly RunningAgent[];
  readonly tasks: readonly ManagedTask[];
  readonly managers: readonly ListedAgent[];
  readonly waiting: number;
}): LiveActivityContentState {
  const { running, tasks, managers, waiting } = held;

  return {
    running: running.length,
    waiting,
    agents: running.slice(0, LIVE_ACTIVITY_BOUNDS.MAX_AGENTS).map(rowOf),
    ...managerRowsOf(running, tasks, managers),
  };
}
