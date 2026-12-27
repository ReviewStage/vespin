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
import { listedAgentOf, type TaskListLiveRows } from "./task-list-live.js";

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

  it("leaves a paused turn to its offline Mac, as it does a queued one", () => {
    const away = (status: TurnStatus) => read({ ...row(status), waitsOnDevice: true }).hold;

    expect(away(TURN_STATUS.QUEUED)).toBeUndefined();
    expect(away(TURN_STATUS.PAUSED)).toBeUndefined();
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
