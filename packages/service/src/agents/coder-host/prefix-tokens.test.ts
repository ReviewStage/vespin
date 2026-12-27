import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Option } from "effect";
import { describe, expect, it } from "vitest";
import { type AgentStanding, TOOL_GATE } from "../tool-catalog/gates.js";
import { prefixTokensOf } from "./prefix-tokens.js";

const CODER: AgentStanding = {
  agent: Option.none(),
  open: new Set([TOOL_GATE.TASK, TOOL_GATE.REPOSITORY, TOOL_GATE.SANDBOX, TOOL_GATE.UNMANAGED]),
};

const toolsOf = (harness: Parameters<typeof prefixTokensOf>[1], connected = false) =>
  prefixTokensOf("", harness, CODER, connected).toolDefinitions;

describe("prefixTokensOf", () => {
  it("counts a prompt's UTF-8 bytes at four to a token", () => {
    expect(prefixTokensOf("né né", RUNNER_HARNESS.CODEX, CODER, false).systemPrompt).toBe(2);
  });

  it("counts only the tools each harness loads upfront", () => {
    expect(toolsOf(RUNNER_HARNESS.CODEX, true)).toBe(0);
    expect(toolsOf(RUNNER_HARNESS.GEMINI)).toBeGreaterThan(0);
    expect(toolsOf(RUNNER_HARNESS.CLAUDE_CODE)).toBeGreaterThan(toolsOf(RUNNER_HARNESS.GEMINI));
    expect(toolsOf(RUNNER_HARNESS.CURSOR)).toBeGreaterThan(toolsOf(RUNNER_HARNESS.CLAUDE_CODE));
    expect(toolsOf(RUNNER_HARNESS.CLAUDE_CODE, true)).toBeGreaterThan(
      toolsOf(RUNNER_HARNESS.CLAUDE_CODE),
    );
  });
});
