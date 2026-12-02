import { describe, expect, it } from "vitest";
import { COMMANDS } from "./commands/index.js";
import { MEMBER_MCP_CLI_PARITY } from "./mcp-parity.js";

interface CommandNode {
  readonly name: string;
  readonly subcommands: ReadonlyArray<{ readonly commands: ReadonlyArray<CommandNode> }>;
}

function reaches(commands: ReadonlyArray<CommandNode>, path: ReadonlyArray<string>): boolean {
  const [head, ...rest] = path;
  const command = commands.find((candidate) => candidate.name === head);

  if (command === undefined) return false;

  if (rest.length === 0) return true;

  return reaches(
    command.subcommands.flatMap((group) => group.commands),
    rest,
  );
}

describe("MEMBER_MCP_CLI_PARITY", () => {
  it("names only commands vespin has", () => {
    const missing = Object.values(MEMBER_MCP_CLI_PARITY).flatMap((row) =>
      "command" in row && !reaches(COMMANDS, row.command) ? [row.command.join(" ")] : [],
    );

    expect(missing).toEqual([]);
  });
});
