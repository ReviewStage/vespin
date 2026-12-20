import { describe, expect, it } from "vitest";
import { type AgentTreeTop, agentTreeLines } from "./agent-tree-model.js";

function top(agent: string, nested: readonly string[], open: boolean): AgentTreeTop<string> {
  return { agent, nested, open, onOpenChange: () => undefined };
}

describe("agentTreeLines", () => {
  it("stands every agent as its own line, nesting a Manager's agents one deep only while it is open", () => {
    const lines = agentTreeLines([
      top("Docs manager", [], false),
      top("Release manager", ["Fix the flaky test", "Drop the invite table"], true),
      top("Triage manager", ["Read the crash log"], false),
    ]);

    expect(lines.map(({ agent, depth }) => [agent, depth])).toEqual([
      ["Docs manager", 0],
      ["Release manager", 0],
      ["Fix the flaky test", 1],
      ["Drop the invite table", 1],
      ["Triage manager", 0],
    ]);
  });

  it("gives a fold only to a Manager with agents, which asks to turn its open state over", () => {
    const asked: boolean[] = [];

    const lines = agentTreeLines([
      top("Docs manager", [], false),
      {
        ...top("Triage manager", ["Read the crash log"], false),
        onOpenChange: (open) => asked.push(open),
      },
    ]);

    expect(lines[0]?.fold).toBeUndefined();
    expect(lines[1]?.fold?.open).toBe(false);

    lines[1]?.fold?.onToggle();

    expect(asked).toEqual([true]);
  });
});
