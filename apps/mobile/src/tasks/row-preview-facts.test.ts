import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { describe, expect, it } from "vitest";
import { chipCardIds, managerRowPreview } from "./row-preview-facts.js";

const MANAGER_FACTS = { name: "Release", readerId: "ada", shared: false, counts: [] } as const;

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
  it("is absent for an agent with no face", () => {
    expect(managerRowPreview(MANAGER, MANAGER_FACTS)).toBeUndefined();
  });

  it("names who started it only where others share the workspace", () => {
    const faced: ListedAgent = {
      ...MANAGER,
      face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE },
    };

    expect(managerRowPreview(faced, MANAGER_FACTS)).toMatchObject({ startedBy: undefined });
    expect(managerRowPreview(faced, { ...MANAGER_FACTS, shared: true })).toMatchObject({
      startedBy: { name: "Ada", you: true, at: 1 },
    });
  });
});
