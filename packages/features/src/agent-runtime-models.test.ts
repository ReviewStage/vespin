import assert from "node:assert/strict";
import { test } from "vitest";
import { switchModels } from "./agent-runtime-models.js";
import { AGENT_RUNTIME } from "./agent-wire.js";

test("a harness switch offers the models its starter pays for, not the ones the reader pays for", () => {
  // The reader keeps a Google key and no OpenAI one; the agent's starter is the other way round.
  const models = [
    { id: "anthropic/claude-opus-5.5", provider: "anthropic" },
    { id: "openai/gpt-5.5", provider: "openai", credentialMissing: true },
    { id: "google/gemini-4-neon", provider: "google" },
  ];

  const offered = switchModels(models, AGENT_RUNTIME.CLAUDE_CODE, {
    permissionMode: undefined,
    macProviders: undefined,
    paidProviders: ["anthropic", "openai"],
  });

  assert.deepEqual(
    offered.map((model) => model.id),
    ["anthropic/claude-opus-5.5", "openai/gpt-5.5"],
  );
});
