import { AGENT_BRIEF, type AgentContext } from "@repo/features/agent-wire";
import { expect, it } from "vitest";
import { contextRows } from "./agent-context-model.js";

function context(estimated: AgentContext["estimated"]): AgentContext {
  return {
    windowTokens: 200_000,
    compactionThresholdTokens: 160_000,
    inputTokens: 50_000,
    outputTokens: 1_000,
    estimated,
    measuredAt: 0,
  };
}

it.each([
  {
    runner: "hosted",
    estimated: { systemPromptTokens: 4_000, toolDefinitionTokens: 6_000, briefTokens: 2_000 },
    rows: [
      ["System prompt", 4_000],
      ["Tool definitions", 6_000],
      ["Description", 2_000],
      ["Conversation", 38_000],
    ],
  },
  {
    runner: "native",
    estimated: { systemPromptTokens: 0, toolDefinitionTokens: 0, briefTokens: 2_000 },
    rows: [
      ["Description", 2_000],
      ["Conversation", 48_000],
    ],
  },
])("draws only the parts a $runner runner counted", ({ estimated, rows }) => {
  expect(
    contextRows(context(estimated), AGENT_BRIEF.DESCRIPTION).map((row) => [row.label, row.tokens]),
  ).toEqual(rows);
});
