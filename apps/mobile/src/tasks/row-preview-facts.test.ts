import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { TURN_STATUS } from "@repo/wire";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chipCardIds, managerRowPreview } from "./row-preview-facts.js";

const MANAGER_FACTS = { name: "Release", readerId: "ada", shared: false, counts: [] } as const;

const FACE = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE };

const MANAGER: ListedAgent = {
  id: "manager",
  taskId: null,
  model: "claude-opus-5-5",
  effort: "high",
  title: "Release",
  kind: AGENT_KIND.MANAGER,
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  workspaceId: "workspace",
  repository: null,
  startedBy: { userId: "ada", name: "Ada" },
};

describe("chipCardIds", () => {
  it("names the row behind a task, agent, or inbox thread chip", () => {
    expect(chipCardIds({ kind: ENTITY_KIND.PLAN, taskId: "task" })).toEqual({ taskId: "task" });
    expect(chipCardIds({ kind: ENTITY_KIND.AGENT, agentId: "agent" })).toEqual({
      agentId: "agent",
    });
    expect(chipCardIds({ kind: ENTITY_KIND.INBOX_ITEM, taskId: "task", itemId: "item" })).toEqual({
      itemId: "item",
    });
  });

  it("names none for a chip that only sits in a task or an agent", () => {
    expect(chipCardIds({ kind: ENTITY_KIND.SECTION, taskId: "task", anchor: "goal" })).toEqual({});
    expect(
      chipCardIds({ kind: ENTITY_KIND.MESSAGE, agentId: "agent", messageId: "message" }),
    ).toEqual({});
    expect(chipCardIds(undefined)).toEqual({});
  });
});

describe("managerRowPreview", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("words a usage limit's reset for the day the card is drawn", () => {
    const resetsAt = new Date(2027, 0, 2, 15).getTime();

    const held: ListedAgent = {
      ...MANAGER,
      status: AGENT_STATUS.RUNNING,
      turn: { id: "turn", status: TURN_STATUS.PAUSED, queuedAt: 0, waitsUntil: resetsAt },
    };

    vi.useFakeTimers({ now: new Date(2027, 0, 1, 15) });
    expect(managerRowPreview(held, FACE, MANAGER_FACTS)).toMatchObject({
      held: expect.stringMatching(/Resets Sat/u),
    });

    vi.setSystemTime(new Date(2027, 0, 2, 9));
    expect(managerRowPreview(held, FACE, MANAGER_FACTS)).toMatchObject({
      held: expect.stringMatching(/Resets 3:00/u),
    });
  });

  it("names who started it only where others share the workspace", () => {
    expect(managerRowPreview(MANAGER, FACE, MANAGER_FACTS)).toMatchObject({ startedBy: undefined });
    expect(managerRowPreview(MANAGER, FACE, { ...MANAGER_FACTS, shared: true })).toMatchObject({
      startedBy: { name: "Ada", you: true, at: 1 },
    });
  });
});
