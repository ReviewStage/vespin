import { AGENT_TOOL } from "@repo/features/agent-tools";
import type { ProviderKeysCopyParams, SubscriptionStopAtParams } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeysAnswer,
  type SubscriptionKeySummary,
} from "@repo/features/provider-key-wire";
import { MESSAGE_ROLE, TURN_STATUS, type WireRecord } from "@repo/wire";
import { USAGE_LIMIT_AGENT, USAGE_LIMIT_PART, type UsageLimitNotice } from "@repo/wire/ui-messages";
import type { AppManagerChat, AppProviderKeyList, AppTranscript } from "./app-state.js";
import { ran, said } from "./fixture-notices-agent.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const FIXTURE_USAGE_LIMIT_AGENT_ID = "3b1f9c2e-6a4d-4e8b-9f17-2c5d8e0a7b43";

export const FIXTURE_LIMITED_MANAGER_ID = "5d2e8f1a-7b3c-4f6d-9a28-4e6f0c1b8d57";

const LIMITED_MANAGER_NAME = "Billing manager";

const LIMITED_MANAGER_TURN_ID = "fixture-limited-manager-paused";

const LIMITED_MANAGER_ASK =
  "Check that every billing export matches the ledger, and tell me what's off.";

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
    availableConnections: [
      {
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        kind: PROVIDER_KEY_KIND.API_KEY,
        id: "c1d8f3a6-5b2e-4f70-9a14-6e3b8d2c7f06",
        addedAt: now - 20 * DAY,
        label: "Research key",
        hint: "…8c2f",
        sources: [{ workspaceId: "fixture-workspace-acme", workspaceName: "Acme" }],
      },
      {
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        id: "c1d8f3a6-5b2e-4f70-9a14-6e3b8d2c7f07",
        addedAt: now - 10 * DAY,
        email: "dean@example.com",
        hint: "…5e1b",
        sources: [
          { workspaceId: "fixture-workspace-acme", workspaceName: "Acme" },
          { workspaceId: "fixture-workspace-relay", workspaceName: "Relay" },
        ],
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
        stopAtPercent: 80,
        usageWindows: [
          { usedPercent: 38, windowMins: 5 * 60, resetsAt: now + 2 * HOUR + 14 * MINUTE },
          { usedPercent: 61, windowMins: 7 * 24 * 60, resetsAt: now + 3 * DAY + 5 * HOUR },
        ],
        usageHeardAt: now - 4 * MINUTE,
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
      {
        ...fixtureResetPlan(now),
        usageWindows: [
          { usedPercent: 100, windowMins: 5 * 60, resetsAt: now + HOUR + 20 * MINUTE },
          { usedPercent: 52, windowMins: 7 * 24 * 60, resetsAt: now + 4 * DAY + 2 * HOUR },
        ],
        usageHeardAt: now - 2 * HOUR,
      },
      {
        ...kept,
        provider: PROVIDER_KEY_PROVIDER.GOOGLE,
        kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
        id: "c1d8f3a6-5b2e-4f70-9a14-6e3b8d2c7f05",
        email: "dean@example.com",
        hint: "…5e8b",
        forAgents: true,
        usageWindows: [{ usedPercent: 12, windowMins: 24 * 60, resetsAt: now + 9 * HOUR }],
        usageHeardAt: now - 4 * MINUTE,
      },
    ],
    workspaceKeys: [
      {
        ...kept,
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        id: "c1d8f3a6-5b2e-4f70-9a14-6e3b8d2c7f05",
        hint: "…5c1e",
        baseUrl: "https://gateway.example.com/v1",
      },
      {
        ...kept,
        provider: PROVIDER_KEY_PROVIDER.CURSOR,
        status: PROVIDER_KEY_STATUS.INVALID,
        id: "c1d8f3a6-5b2e-4f70-9a14-6e3b8d2c7f06",
        hint: "…8a40",
      },
    ],
  };
}

export function fixtureConnectionsCopied(
  accounts: ProviderKeysAnswer,
  { sourceCredentialId }: ProviderKeysCopyParams,
  now: number,
): ProviderKeysAnswer {
  const available = accounts.availableConnections ?? [];
  const copied = available.find(({ id }) => id === sourceCredentialId);

  if (copied === undefined) return { ...accounts, connectedFromSource: [] };
  const { kind, sources: _sources, ...connection } = copied;
  const subscriptions = accounts.subscriptions ?? [];

  const row = {
    ...connection,
    position: [...accounts.keys, ...subscriptions].filter(
      ({ provider }) => provider === copied.provider,
    ).length,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    statusAt: now,
  };

  return {
    ...accounts,
    ...(kind === PROVIDER_KEY_KIND.API_KEY
      ? { keys: [...accounts.keys, row] }
      : { subscriptions: [...subscriptions, { ...row, kind, forAgents: true }] }),
    availableConnections: available.filter((each) => each !== copied),
    connectedFromSource: [copied.provider],
  };
}

function planChanged(
  rows: AppProviderKeyList,
  id: string,
  change: (plan: SubscriptionKeySummary) => SubscriptionKeySummary,
): AppProviderKeyList {
  return {
    ...rows,
    subscriptions: (rows.subscriptions ?? []).map((plan) => (plan.id === id ? change(plan) : plan)),
  };
}

export function fixtureCapSet(
  rows: AppProviderKeyList,
  { subscriptionId, stopAtPercent }: SubscriptionStopAtParams,
): AppProviderKeyList {
  return planChanged(rows, subscriptionId, ({ stopAtPercent: _was, ...plan }) =>
    stopAtPercent === null ? plan : { ...plan, stopAtPercent },
  );
}

export function fixtureUsageHeard(
  rows: AppProviderKeyList,
  subscriptionId: string,
  now: number,
): AppProviderKeyList {
  return planChanged(rows, subscriptionId, (plan) => ({ ...plan, usageHeardAt: now }));
}

export function fixtureResetSpent(
  rows: AppProviderKeyList,
  subscriptionId: string,
  now: number,
): AppProviderKeyList {
  return planChanged(rows, subscriptionId, (plan) => ({
    ...plan,
    resetCredits: Math.max(0, (plan.resetCredits ?? 0) - 1),
    resetCreditExpiries: (plan.resetCreditExpiries ?? []).slice(1),
    usageWindows: (plan.usageWindows ?? []).map((window) => ({ ...window, usedPercent: 0 })),
    usageHeardAt: now,
  }));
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

export function fixtureLimitedManager(base: AgentSummary, now: number): AgentSummary {
  return {
    ...base,
    id: FIXTURE_LIMITED_MANAGER_ID,
    title: LIMITED_MANAGER_NAME,
    taskId: null,
    kind: AGENT_KIND.MANAGER,
    face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.PURPLE },
    status: AGENT_STATUS.RUNNING,
    turnId: LIMITED_MANAGER_TURN_ID,
    turn: {
      id: LIMITED_MANAGER_TURN_ID,
      queuedAt: now - 30 * MINUTE,
      status: TURN_STATUS.PAUSED,
      waitsUntil: now + 2 * HOUR,
    },
  };
}

export function fixtureLimitedManagerTranscript(
  now: number,
  reader: { readonly userId: string; readonly name: string },
): AppTranscript {
  const messages: readonly AgentTranscriptMessage[] = [
    said("fixture-limited-manager-ask", now - 30 * MINUTE, LIMITED_MANAGER_ASK, reader),
    {
      id: LIMITED_MANAGER_TURN_ID,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        ran("fixture-limited-manager-run", "ls exports/", "invoices.csv\nledger.csv\npayouts.csv"),
        {
          type: USAGE_LIMIT_PART,
          data: { agent: USAGE_LIMIT_AGENT.CLAUDE, resetsAt: now + 2 * HOUR },
        },
      ],
      startedAt: now - 30 * MINUTE,
    },
  ];

  return {
    messages,
    cursor: `${messages.length}:0`,
    word: {
      status: AGENT_STATUS.RUNNING,
      runStartedAt: now - 30 * MINUTE,
      title: LIMITED_MANAGER_NAME,
      caughtUp: true,
    },
    pages: 1,
  };
}

export function fixtureLimitedManagerChat(
  now: number,
  reader: { readonly userId: string; readonly name: string },
): AppManagerChat {
  const line = {
    attachments: [],
    threadRoot: null,
    broadcast: false,
    lineId: null,
    editedAt: null,
  };

  return {
    messages: [
      {
        ...line,
        id: "7d1e5a93",
        clientKey: "fixture-limited-manager-chat-2",
        seq: 2,
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorName: LIMITED_MANAGER_NAME,
        text: "On it. I'll compare invoices first, then payouts.",
        turnId: LIMITED_MANAGER_TURN_ID,
        createdAt: now - 29 * MINUTE,
      },
      {
        ...line,
        id: "7d1e5a92",
        clientKey: "fixture-limited-manager-chat-1",
        seq: 1,
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: reader.userId,
        authorName: reader.name,
        text: LIMITED_MANAGER_ASK,
        turnId: null,
        createdAt: now - 30 * MINUTE,
      },
    ],
  };
}
