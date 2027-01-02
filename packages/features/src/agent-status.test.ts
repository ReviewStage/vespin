import { TURN_STATUS, type TurnStatus } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { BOOT_PHASE } from "./agent-boot.js";
import { offersStop, queuedMayGoNow, turnUnderWay, usageHoldOf } from "./agent-status.js";
import {
  AGENT_BRIEF,
  AGENT_KIND,
  AGENT_STATUS,
  listedAgentOfPage,
  MANAGER_ROLE,
} from "./agent-wire.js";
import { GLYPH_STATE, shownGlyphState } from "./glyph-state.js";
import { runningAgentsOf } from "./live-activity-state.js";
import { managerCardCounts, managerOverview } from "./manager-overview-model.js";
import { personPage } from "./person-page-model.js";
import { agentTree } from "./task-agents-model.js";
import {
  agentsTallyOf,
  listedAgentOf,
  summaryOfTally,
  type TaskListLiveRows,
} from "./task-list-live.js";
import type { TaskSummary } from "./task-wire.js";

describe("offersStop and turnUnderWay", () => {
  it.each([
    { case: "a running turn", agent: { status: AGENT_STATUS.RUNNING }, expected: true },
    { case: "a booting agent", agent: { status: AGENT_STATUS.STARTING }, expected: false },
    {
      case: "an agent whose stop was asked",
      agent: { status: AGENT_STATUS.RUNNING, stoppable: false as const },
      expected: false,
    },
  ])("$case: $expected", ({ agent, expected }) => {
    expect({ stop: offersStop(agent), steers: turnUnderWay(agent) }).toEqual({
      stop: expected,
      steers: expected,
    });
  });
});

describe("queuedMayGoNow", () => {
  const idle = { status: AGENT_STATUS.COMPLETED, turnId: "turn", boot: null, read: true };

  it.each([
    { case: "an idle agent", agent: idle, expected: true },
    {
      case: "a booting agent",
      agent: { ...idle, status: AGENT_STATUS.STARTING, boot: BOOT_PHASE.STARTING },
      expected: false,
    },
    {
      case: "a starting agent with no turn and no page read",
      agent: { ...idle, status: AGENT_STATUS.STARTING, turnId: null, boot: undefined, read: false },
      expected: false,
    },
  ])("$case: $expected", ({ agent, expected }) => {
    expect(queuedMayGoNow(agent)).toBe(expected);
  });
});

describe("a listed agent whose turn waits out a usage limit", () => {
  const row = (turnStatus: TurnStatus): TaskListLiveRows["agents"][number] => ({
    id: "3f1d2c4b-5a6e-4f70-8a91-b2c3d4e5f607",
    taskId: "task",
    workspaceId: "workspace",
    model: "anthropic/claude-opus-5.6",
    effort: "high",
    contextWindow: null,
    title: "Invite flow",
    brief: AGENT_BRIEF.DESCRIPTION,
    repository: null,
    starterId: "user",
    starterName: "Dana",
    automationId: null,
    automationName: null,
    archivedAt: null,
    archivedBy: null,
    archiverName: null,
    disabledServers: null,
    published: null,
    startedFrom: null,
    pinnedAt: null,
    pinPosition: null,
    createdAt: 1_000,
    turnId: "5d9f3b7c-2e4a-4f6b-8c8d-3e5f7a9b1c2d",
    turnStatus,
    cancelRequested: false,
    queuedAt: 1_000,
    startedAt: 1_000,
    settledAt: null,
    turnSessionEnded: null,
    awaitingLineAt: null,
    waitsUntil: 60_000,
  });

  const read = (turn: TaskListLiveRows["agents"][number]) => {
    const agent = listedAgentOf(turn, false, undefined);

    return {
      status: agent.status,
      stops: offersStop(agent),
      hold: usageHoldOf(agent.turn),
      glyph: shownGlyphState(agent),
    };
  };

  it("reads a paused turn as it reads a running one that waits", () => {
    const held = {
      status: AGENT_STATUS.RUNNING,
      stops: true,
      hold: { resetsAt: 60_000, onCap: false },
      glyph: GLYPH_STATE.REST,
    };

    expect(read(row(TURN_STATUS.RUNNING))).toEqual(held);
    expect(read(row(TURN_STATUS.PAUSED))).toEqual(held);
    expect(read(row(TURN_STATUS.QUEUED))).toEqual({ ...held, stops: false });
  });

  it("runs for the Live Activity once it started, even at the moment it was queued", () => {
    const runs = (turn: TaskListLiveRows["agents"][number]) =>
      runningAgentsOf([listedAgentOf(turn, false, undefined)], 2_000).length;

    expect(runs(row(TURN_STATUS.PAUSED))).toBe(1);
    expect(runs({ ...row(TURN_STATUS.PAUSED), startedAt: null })).toBe(0);
  });

  it("leaves a paused turn to its offline Mac, as it does a queued one", () => {
    const away = (status: TurnStatus) => read({ ...row(status), waitsOnDevice: true }).hold;

    expect(away(TURN_STATUS.QUEUED)).toBeUndefined();
    expect(away(TURN_STATUS.PAUSED)).toBeUndefined();
  });

  it("counts as at work nowhere the app counts agents at work, until its turn runs again", () => {
    const managerId = "9c1e7a52-0b3d-4c8f-a6e4-1d2f3a4b5c6d";

    const task: TaskSummary = {
      id: "task",
      workspaceId: "workspace",
      name: "Invites",
      createdAt: 1,
      updatedAt: 1,
      repository: null,
    };

    const counted = (turn: TaskListLiveRows["agents"][number]) => {
      const listed = listedAgentOf(turn, false, undefined);
      const agent = { ...listed, startedByAgentId: managerId, worksFor: ["user"] };
      const started = { managerId, agents: [agent], pullRequests: [] };
      const manager = { ...listed, id: managerId };

      return {
        task: summaryOfTally(agentsTallyOf([{ row: turn, pastGrace: false }], 0), undefined)
          ?.working,
        overview: managerOverview({ ...started, tasks: [task], now: 2_000 }).working,
        card: managerCardCounts({ ...started, waiting: 0 }).length,
        person: personPage("user", [task], [agent], undefined).working.length,
        under: agentTree(
          [manager, agent],
          (each) => each,
          () => false,
        )[0]?.started?.working,
      };
    };

    const nowhere = { task: 0, overview: 0, card: 0, person: 0, under: 0 };
    const everywhere = { task: 1, overview: 1, card: 1, person: 1, under: 1 };

    expect(counted(row(TURN_STATUS.PAUSED))).toEqual(nowhere);
    expect(counted({ ...row(TURN_STATUS.PAUSED), waitsOnDevice: true })).toEqual(nowhere);
    expect(counted({ ...row(TURN_STATUS.RUNNING), waitsUntil: null })).toEqual(everywhere);
  });

  it("reads a Chief of Staff as private, as nobody but its member opens it", () => {
    const manager = { ...row(TURN_STATUS.RUNNING), taskId: null, kind: AGENT_KIND.MANAGER };
    const chief = { ...manager, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF };

    expect(listedAgentOf(chief, false, undefined).isPrivate).toBe(true);
    expect(listedAgentOf(manager, false, undefined).isPrivate).toBeUndefined();

    const { isPrivate: _, ...listed } = listedAgentOf(chief, false, undefined);
    const page = { ...listed, automationId: null, repositories: [] };
    expect(listedAgentOfPage(page).isPrivate).toBe(true);
  });
});
