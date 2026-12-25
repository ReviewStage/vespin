import { describe, expect, it } from "vitest";
import { type AgentTreeTop, agentTreeLines } from "./agent-tree-model.js";

function top(
  agent: string,
  nested: readonly AgentTreeTop<string>[] = [],
  open = false,
): AgentTreeTop<string> {
  return { agent, nested, open, onOpenChange: () => undefined };
}

describe("agentTreeLines", () => {
  it("nests each open agent's own under it, with a rail past every ancestor that has more to come", () => {
    const lines = agentTreeLines([
      top(
        "Chief of Staff",
        [
          top("Docs manager"),
          top("Release manager", [top("Fix the flaky test"), top("Drop the invite table")], true),
          top("Triage manager", [top("Read the crash log")]),
          top("Launch manager", [top("Write the launch post")], true),
        ],
        true,
      ),
      top("Sort the backlog"),
    ]);

    expect(lines.map(({ agent, depth, lineage }) => [agent, depth, lineage])).toEqual([
      ["Chief of Staff", 0, undefined],
      ["Docs manager", 1, { rails: [], last: false }],
      ["Release manager", 1, { rails: [], last: false }],
      ["Fix the flaky test", 2, { rails: [true], last: false }],
      ["Drop the invite table", 2, { rails: [true], last: true }],
      ["Triage manager", 1, { rails: [], last: false }],
      ["Launch manager", 1, { rails: [], last: true }],
      ["Write the launch post", 2, { rails: [false], last: true }],
      ["Sort the backlog", 0, undefined],
    ]);
  });

  it("gives a fold only to an agent with others under it, which asks to turn its open state over", () => {
    const asked: boolean[] = [];

    const lines = agentTreeLines([
      top("Docs manager"),
      {
        ...top("Triage manager", [top("Read the crash log")]),
        onOpenChange: (open) => asked.push(open),
      },
    ]);

    expect(lines[0]?.fold).toBeUndefined();
    expect(lines[1]?.fold?.open).toBe(false);

    lines[1]?.fold?.onToggle();

    expect(asked).toEqual([true]);
  });
});
