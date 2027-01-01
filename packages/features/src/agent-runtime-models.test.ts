import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_PERMISSION_MODE, type AgentPermissionMode } from "./agent-approval-wire.js";
import {
  noticeHarnessOf,
  switchModels,
  usageLimitAgentOf,
  withRunnableWindows,
} from "./agent-runtime-models.js";
import { AGENT_RUNTIME, CONTEXT_WINDOW } from "./agent-wire.js";
import { choiceOn } from "./model-effort.js";

test("a harness switch offers the models its starter pays for, not the ones the reader pays for", () => {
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

test("a harness switch offers only the harnesses that take the agent's permission mode", () => {
  const models = [
    { id: "anthropic/claude-opus-5.5", provider: "anthropic" },
    { id: "openai/gpt-5.5", provider: "openai" },
    { id: "cursor/composer-2.5", provider: "cursor" },
  ];

  const offeredIn = (permissionMode: AgentPermissionMode) =>
    switchModels(models, AGENT_RUNTIME.CLAUDE_CODE, {
      permissionMode,
      macProviders: undefined,
    }).map((model) => model.id);

  assert.deepEqual(offeredIn(AGENT_PERMISSION_MODE.ASK), [
    "anthropic/claude-opus-5.5",
    "openai/gpt-5.5",
  ]);
  assert.ok(offeredIn(AGENT_PERMISSION_MODE.FULL_ACCESS).includes("cursor/composer-2.5"));
});

test("a context window is offered, and kept as the effort changes, only on a harness that runs it", () => {
  const contextWindows = { standardTokens: 256_000, longTokens: 1_000_000 };

  const offered = withRunnableWindows([
    { id: "anthropic/a", name: "A", provider: "anthropic", efforts: [], contextWindows },
    { id: "openai/b", name: "B", provider: "openai", efforts: [], contextWindows },
    { id: "google/c", name: "C", provider: "google", efforts: [], contextWindows },
    { id: "cursor/d", name: "D", provider: "cursor", efforts: [], contextWindows },
  ]);

  assert.deepEqual(
    offered.filter((model) => "contextWindows" in model).map((model) => model.id),
    ["cursor/d"],
  );

  const kept = (model: string) =>
    choiceOn(offered, { model, effort: "high" }, CONTEXT_WINDOW.STANDARD);

  assert.deepEqual(kept("openai/b"), { model: "openai/b", effort: "high" });
  assert.deepEqual(kept("cursor/d"), {
    model: "cursor/d",
    effort: "high",
    contextWindow: CONTEXT_WINDOW.STANDARD,
  });
});

test("a notice for a model no provider parses names the agent's own harness, never Claude", () => {
  const harness = noticeHarnessOf(AGENT_RUNTIME.GEMINI, "gemini-4-neon");

  assert.equal(harness === undefined ? undefined : usageLimitAgentOf(harness), "Gemini");
  assert.equal(noticeHarnessOf(AGENT_RUNTIME.RETIRED, "gemini-4-neon"), undefined);
});
