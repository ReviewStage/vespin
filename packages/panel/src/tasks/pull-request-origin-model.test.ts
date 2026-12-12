import { FROM_MESSAGE_HOW } from "@repo/features/agent-wire";
import { describe, expect, it } from "vitest";
import { ORIGIN_ROOT, type OriginAgent, originTrailOf } from "./pull-request-origin-model.js";

const ASKED = { agentId: "chief", chatId: "chat-1", how: FROM_MESSAGE_HOW.NAMED };

function agent(id: string, fields: Partial<OriginAgent> = {}): OriginAgent {
  return { id, taskId: null, createdAt: 0, ...fields };
}

function rows(...agents: OriginAgent[]) {
  const byId = new Map(agents.map((each) => [each.id, each]));

  return (agentId: string) => byId.get(agentId);
}

describe("originTrailOf", () => {
  it("roots a relayed chain at the member's message and lists each start in order", () => {
    const chief = agent("chief", { startedBy: { userId: "dean", name: "Dean" }, createdAt: 1 });
    const fixer = agent("fixer", { startedByAgentId: "chief", fromMessage: ASKED, createdAt: 5 });

    const worker = agent("worker", {
      startedByAgentId: "fixer",
      taskId: "task-1",
      fromMessage: ASKED,
      createdAt: 9,
    });

    expect(originTrailOf(worker, rows(chief, fixer, worker))).toEqual({
      root: { kind: ORIGIN_ROOT.MESSAGE, from: ASKED },
      starts: [
        { by: "chief", agentId: "fixer", taskId: undefined, at: 5 },
        { by: "fixer", agentId: "worker", taskId: "task-1", at: 9 },
      ],
      via: "fixer",
      opener: "worker",
      missing: undefined,
    });
  });

  it.each([
    {
      case: "an automation's run",
      top: agent("run", { automationId: "auto-1", automationName: "Nightly", createdAt: 3 }),
      root: {
        kind: ORIGIN_ROOT.AUTOMATION,
        automationId: "auto-1",
        name: "Nightly",
        started: "run",
        at: 3,
      },
    },
    {
      case: "a member's own start",
      top: agent("run", { startedBy: { userId: "ada", name: "Ada" }, createdAt: 3 }),
      root: { kind: ORIGIN_ROOT.PERSON, userId: "ada", name: "Ada", started: "run", at: 3 },
    },
  ])("roots a chain with no message at $case", ({ top, root }) => {
    expect(originTrailOf(top, rows(top)).root).toEqual(root);
  });

  it("stops at an ancestor not yet read and names it to be fetched", () => {
    const worker = agent("worker", { startedByAgentId: "gone", createdAt: 4 });

    expect(originTrailOf(worker, rows(worker))).toMatchObject({
      root: undefined,
      starts: [{ by: "gone", agentId: "worker", at: 4 }],
      missing: "gone",
    });
  });

  it("ends a chain whose starters loop back on themselves", () => {
    const a = agent("a", { startedByAgentId: "b" });
    const b = agent("b", { startedByAgentId: "a" });

    expect(originTrailOf(a, rows(a, b)).starts).toEqual([
      { by: "b", agentId: "a", taskId: undefined, at: 0 },
    ]);
  });
});
