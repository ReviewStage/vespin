import assert from "node:assert/strict";
import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { AGENT_FAILURE } from "@repo/wire/agents";
import { test } from "vitest";
import { agentFailureWords } from "./agent-failure-words.js";
import { runtimeModelRule } from "./agent-runtime-models.js";
import { AGENT_PAYER, LOCAL_AGENT_REFUSAL } from "./agent-wire.js";
import { COMPACTS_AT, HARNESS_SPEC, type HarnessSpec, UPFRONT_TOOLS } from "./harness-spec.js";

type BranchedFacts = Pick<
  HarnessSpec,
  | "sessions"
  | "shell"
  | "instructionsGo"
  | "upfrontTools"
  | "compactsAt"
  | "flattensTurn"
  | "checksPickup"
  | "missingOnMac"
>;

const FACTS = {
  [RUNNER_HARNESS.CLAUDE_CODE]: {
    sessions: { onDisk: true, inPlace: false, cut: true },
    shell: "Bash",
    instructionsGo: "Appended to Claude Code's own system prompt, which isn't shown.",
    upfrontTools: { ours: UPFRONT_TOOLS.LOADED_FIRST, gateway: true },
    compactsAt: COMPACTS_AT.RESERVE,
    flattensTurn: false,
    checksPickup: false,
    missingOnMac: LOCAL_AGENT_REFUSAL.NO_HARNESS,
  },
  [RUNNER_HARNESS.CODEX]: {
    sessions: { onDisk: true, inPlace: false, cut: true },
    shell: "your shell",
    instructionsGo: "Given to Codex as its developer instructions.",
    upfrontTools: { ours: UPFRONT_TOOLS.NONE, gateway: false },
    compactsAt: COMPACTS_AT.SHARE,
    flattensTurn: false,
    checksPickup: false,
    missingOnMac: LOCAL_AGENT_REFUSAL.CODEX,
  },
  [RUNNER_HARNESS.CURSOR]: {
    sessions: { onDisk: false, inPlace: false, cut: true },
    shell: "your shell",
    instructionsGo: "Put before the session's first message, inside <coder_instructions>.",
    upfrontTools: { ours: UPFRONT_TOOLS.EVERY, gateway: true },
    compactsAt: COMPACTS_AT.SHARE,
    flattensTurn: true,
    checksPickup: false,
    missingOnMac: LOCAL_AGENT_REFUSAL.CURSOR,
  },
  [RUNNER_HARNESS.GEMINI]: {
    sessions: { onDisk: true, inPlace: true, cut: false },
    shell: "your shell",
    instructionsGo: "Put before the session's first message, inside <coder_instructions>.",
    upfrontTools: { ours: UPFRONT_TOOLS.AGY_EAGER, gateway: false },
    compactsAt: COMPACTS_AT.SHARE,
    flattensTurn: true,
    checksPickup: true,
    missingOnMac: LOCAL_AGENT_REFUSAL.NO_HARNESS,
  },
} as const satisfies Record<Harness, BranchedFacts>;

const HARNESSES = Object.values(RUNNER_HARNESS);

test.each(HARNESSES)("%s's spec holds what the branches on its name did", (harness) => {
  const {
    sessions,
    shell,
    instructionsGo,
    upfrontTools,
    compactsAt,
    flattensTurn,
    checksPickup,
    missingOnMac,
  } = HARNESS_SPEC[harness];

  assert.deepEqual(
    {
      sessions,
      shell,
      instructionsGo,
      upfrontTools,
      compactsAt,
      flattensTurn,
      checksPickup,
      missingOnMac,
    },
    FACTS[harness],
  );
});

const SPEEDS_PAID_BY = {
  [RUNNER_HARNESS.CLAUDE_CODE]: {
    unpaid: [true, false],
    key: [true, false],
    chatGpt: [true, false],
  },
  [RUNNER_HARNESS.CODEX]: { unpaid: [false, false], key: [true, true], chatGpt: [true, false] },
  [RUNNER_HARNESS.CURSOR]: { unpaid: [true, false], key: [true, false], chatGpt: [true, false] },
  [RUNNER_HARNESS.GEMINI]: { unpaid: [false, false], key: [false, false], chatGpt: [false, false] },
} as const satisfies Record<Harness, Record<string, readonly [fast: boolean, ultrafast: boolean]>>;

test.each(HARNESSES)("%s runs the speeds its payer reaches", (harness) => {
  const speeds = (payer?: Parameters<typeof runtimeModelRule>[1]) => {
    const { fast, ultrafast } = runtimeModelRule(harness, payer);

    return [fast, ultrafast];
  };

  assert.deepEqual(
    {
      unpaid: speeds(),
      key: speeds(AGENT_PAYER.API_KEY),
      chatGpt: speeds(AGENT_PAYER.CHATGPT_SUBSCRIPTION),
    },
    SPEEDS_PAID_BY[harness],
  );
});

test("only Claude Code blames an organization for its plan, and only Gemini its plan's models, and only Grok Build asks for a personal key", () => {
  const blaming = (failure: Parameters<typeof agentFailureWords>[0]) => {
    const plain = agentFailureWords(failure, undefined);

    return HARNESSES.filter(
      (harness) => agentFailureWords(failure, undefined, false, harness) !== plain,
    );
  };

  assert.deepEqual(blaming(AGENT_FAILURE.PLAN_INELIGIBLE), [RUNNER_HARNESS.CLAUDE_CODE]);
  assert.deepEqual(blaming(AGENT_FAILURE.MODEL_NOT_IN_PLAN), [RUNNER_HARNESS.GEMINI]);
  assert.deepEqual(blaming(AGENT_FAILURE.PROVIDER_KEY), [RUNNER_HARNESS.CURSOR]);
});

test("a refused Grok Build key asks whoever holds it for a personal User API key", () => {
  const refused = (holder?: string) =>
    agentFailureWords(AGENT_FAILURE.PROVIDER_KEY, holder, false, RUNNER_HARNESS.CURSOR);

  assert.equal(
    refused(),
    "your API key was refused or cannot be read; Grok Build takes only a personal User API key on a paid plan, so replace yours in Settings with one from its dashboard",
  );
  assert.equal(
    refused("Alex"),
    "Alex's API key was refused or cannot be read; Grok Build takes only a personal User API key on a paid plan, so Alex can replace it in Settings with one from its dashboard",
  );
});
