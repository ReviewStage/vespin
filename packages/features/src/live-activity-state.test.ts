import { TURN_STATUS, type TurnStatus } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "./agent-wire.js";
import { liveActivityStateOf, runningAgentsOf } from "./live-activity-state.js";
import { LIVE_ACTIVITY_LONGEST_TURN_MS } from "./live-activity-wire.js";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "./manager-face.js";
import type { TaskSummary } from "./task-wire.js";

type ManagedTask = Pick<TaskSummary, "id" | "manager">;

const NOW = 1_762_794_528_000;

const FACE = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.TEAL };

function agentOn(
  id: string,
  startedAgo: number,
  more: Partial<ListedAgent> = {},
  turn: {
    readonly status?: TurnStatus;
    readonly queuedAgo?: number;
    readonly unstarted?: true;
  } = {},
): ListedAgent {
  return {
    id,
    taskId: null,
    model: "anthropic/claude-opus-5.6",
    effort: "medium",
    title: `Agent ${id}`,
    createdAt: NOW - startedAgo,
    status: AGENT_STATUS.RUNNING,
    turnId: `turn-${id}`,
    turn: {
      id: `turn-${id}`,
      queuedAt: NOW - (turn.queuedAgo ?? startedAgo + 1),
      status: turn.status ?? TURN_STATUS.RUNNING,
    },
    ...(turn.unstarted === true ? undefined : { turnStartedAt: NOW - startedAgo }),
    workspaceId: "workspace",
    repository: null,
    ...more,
  };
}

function managerOn(id: string, startedAgo: number): ListedAgent {
  return agentOn(id, startedAgo, { kind: AGENT_KIND.MANAGER, title: `Desk ${id}`, face: FACE });
}

function taskUnder(id: string, managerId: string): ManagedTask {
  return { id, manager: { agentId: managerId, name: `Desk ${managerId}`, face: FACE } };
}

const row = (id: string, startedAgo: number) => ({
  id,
  title: `Agent ${id}`,
  startedAt: NOW - startedAgo,
  harness: "anthropic",
});

describe("runningAgentsOf", () => {
  it("counts the turns that started, newest first, as the service does", () => {
    const { QUEUED, PAUSED, SETTLED } = TURN_STATUS;

    const running = runningAgentsOf(
      [
        agentOn("old", 50),
        agentOn("new", 10),
        agentOn("paused", 30, {}, { status: PAUSED, queuedAgo: 30 }),
        agentOn("paused-unstarted", 20, {}, { status: PAUSED, unstarted: true }),
        agentOn("queued", 5, {}, { status: QUEUED, queuedAgo: 5 }),
        agentOn("settled", 5, {}, { status: SETTLED }),
        agentOn("stuck", LIVE_ACTIVITY_LONGEST_TURN_MS),
      ],
      NOW,
    );

    expect(running.map(({ agent }) => agent.id)).toEqual(["new", "paused", "old"]);
  });
});

describe("liveActivityStateOf", () => {
  const stateOf = (agents: readonly ListedAgent[], tasks: readonly ManagedTask[] = []) =>
    liveActivityStateOf({
      running: runningAgentsOf(agents, NOW),
      tasks,
      managers: agents,
      waiting: 2,
    });

  it("keeps what waits when nothing runs", () => {
    expect(stateOf([])).toEqual({ running: 0, waiting: 2, agents: [] });
  });

  it("lists three agents with no manager and counts the rest", () => {
    const state = stateOf([1, 2, 3, 4].map((ago) => agentOn(`${ago}`, ago)));

    expect(state).toEqual({
      running: 4,
      waiting: 2,
      agents: [row("1", 1), row("2", 2), row("3", 3)],
    });
  });

  it("groups agents under the busiest manager, by its task or by who started them", () => {
    const state = stateOf(
      [
        managerOn("busy", 60),
        agentOn("a", 10, { taskId: "task" }),
        agentOn("b", 20, { startedByAgentId: "busy" }),
        agentOn("c", 30, { startedByAgentId: "busy" }),
        agentOn("d", 5, { taskId: "other-task" }),
        agentOn("loose", 40),
      ],
      [taskUnder("task", "busy"), taskUnder("other-task", "quiet")],
    );

    expect(state.managers).toEqual([
      {
        id: "busy",
        name: "Desk busy",
        face: FACE,
        working: 4,
        agents: [row("a", 10), row("b", 20)],
        unlisted: 1,
      },
      { id: "quiet", name: "Desk quiet", face: FACE, working: 1 },
    ]);
    expect(state.unmanaged).toEqual([row("loose", 40)]);
  });
});
