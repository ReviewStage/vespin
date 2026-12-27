import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeysAnswer,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { MESSAGE_ROLE, TURN_STATUS, type WireRecord } from "@repo/wire";
import { USAGE_LIMIT_AGENT, USAGE_LIMIT_PART, type UsageLimitNotice } from "@repo/wire/ui-messages";
import type { AppTranscript } from "./app-state.js";
import { ran, said } from "./fixture-notices-agent.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const FIXTURE_USAGE_LIMIT_AGENT_ID = "3b1f9c2e-6a4d-4e8b-9f17-2c5d8e0a7b43";

const TITLE = "Migrate the billing exports to Parquet";

const PAUSED_TURN_ID = "fixture-usage-limit-paused";

const PLAN_NAME = "ChatGPT Pro";

const KEY_NAME = "OpenAI API key";

const PLAN_ID = "b7e2a9d4-1c3f-4a6e-8d50-9f2b7c4e1a36";

export function fixtureResetPlan(now: number): SubscriptionKeySummary {
  return {
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
    id: PLAN_ID,
    position: 0,
    label: PLAN_NAME,
    email: "dean@example.com",
    hint: "chatgpt…7f2c",
    addedAt: now - 30 * DAY,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    statusAt: now - HOUR,
    forAgents: true,
    resetCredits: 2,
    resetCreditExpiries: [now + 7 * DAY, now + 21 * DAY],
  };
}

export function fixtureProviderAccounts(now: number): ProviderKeysAnswer {
  const kept = {
    position: 0,
    addedAt: now - 30 * DAY,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    statusAt: now - HOUR,
  };

  return {
    keys: [
      {
        ...kept,
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        position: 1,
        id: "c1d8f3a6-5b2e-4f70-9a14-6e3b8d2c7f01",
        hint: "…4d1a",
      },
      {
        ...kept,
        provider: PROVIDER_KEY_PROVIDER.OPENAI,
        position: 1,
        status: PROVIDER_KEY_STATUS.INVALID,
        id: "c1d8f3a6-5b2e-4f70-9a14-6e3b8d2c7f02",
        hint: "…91ab",
      },
    ],
    subscriptions: [
      {
        ...kept,
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        id: "c1d8f3a6-5b2e-4f70-9a14-6e3b8d2c7f03",
        hint: "…7f2c",
        forAgents: true,
      },
      {
        ...kept,
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        position: 2,
        status: PROVIDER_KEY_STATUS.INVALID,
        id: "c1d8f3a6-5b2e-4f70-9a14-6e3b8d2c7f04",
        label: "Work plan",
        hint: "…3b9e",
        forAgents: true,
      },
      fixtureResetPlan(now),
    ],
  };
}

function limit(notice: Omit<UsageLimitNotice, "agent">): WireRecord {
  return { type: USAGE_LIMIT_PART, data: { agent: USAGE_LIMIT_AGENT.CODEX, ...notice } };
}

export function fixtureUsageLimitAgent(base: AgentSummary, now: number): AgentSummary {
  return {
    ...base,
    id: FIXTURE_USAGE_LIMIT_AGENT_ID,
    title: TITLE,
    status: AGENT_STATUS.RUNNING,
    turnId: PAUSED_TURN_ID,
    turn: {
      id: PAUSED_TURN_ID,
      queuedAt: now - 30 * MINUTE,
      status: TURN_STATUS.PAUSED,
      waitsUntil: now + 2 * HOUR,
    },
  };
}

export function fixtureUsageLimitTranscript(
  startedAt: number,
  now: number,
  starter: { readonly userId: string; readonly name: string },
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] = [
    said(
      "fixture-usage-limit-ask",
      startedAt,
      "Move the nightly billing exports from CSV to Parquet.",
      starter,
    ),
    {
      id: "fixture-usage-limit-moved",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        ran("fixture-usage-limit-list-run", "ls exports/", "invoices.csv\nledger.csv\npayouts.csv"),
        limit({ resetsAt: null, moved: { from: PLAN_NAME, to: KEY_NAME } }),
        { type: "text", text: "Three exports write CSV: invoices, ledger, and payouts." },
      ],
      startedAt: startedAt + MINUTE,
      finishedAt: startedAt + 9 * MINUTE,
    },
    said(
      "fixture-usage-limit-worker-ask",
      startedAt + 20 * MINUTE,
      "Have a worker check the ledger export's columns first.",
      starter,
    ),
    {
      id: "fixture-usage-limit-worker",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        {
          type: `tool-${AGENT_TOOL.DELEGATE}`,
          toolCallId: "fixture-usage-limit-delegate",
          state: "output-available",
          input: {
            description: "Check the ledger columns",
            task: "List the ledger export's columns and the type each holds.",
          },
          output: {
            usageLimit: { agent: USAGE_LIMIT_AGENT.CODEX, resetsAt: null },
          },
        },
        { type: "text", text: "The worker stopped at the usage limit before it answered." },
      ],
      startedAt: startedAt + 20 * MINUTE,
      finishedAt: startedAt + 24 * MINUTE,
    },
    said(
      "fixture-usage-limit-stop-ask",
      startedAt + 40 * MINUTE,
      "Check the columns yourself, then.",
      starter,
    ),
    {
      id: "fixture-usage-limit-stopped",
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [{ type: "step-start" }, limit({ resetsAt: null })],
      startedAt: startedAt + 40 * MINUTE,
      finishedAt: startedAt + 41 * MINUTE,
    },
    said("fixture-usage-limit-pause-ask", now - 30 * MINUTE, "Try again on the plan.", starter),
    {
      id: PAUSED_TURN_ID,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [{ type: "step-start" }, limit({ resetsAt: now + 2 * HOUR })],
      startedAt: now - 30 * MINUTE,
    },
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: {
      status: AGENT_STATUS.RUNNING,
      runStartedAt: startedAt,
      title: TITLE,
      caughtUp: true,
      payerSubscriptionId: PLAN_ID,
    },
    pages: 1,
  };
}
