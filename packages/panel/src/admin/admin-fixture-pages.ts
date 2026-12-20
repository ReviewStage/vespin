import { EFFORT } from "@repo/agent-runner/protocol";
import {
  ADMIN_FAILURE_KIND,
  ADMIN_PULL_REQUEST,
  ADMIN_WORKSPACE_KIND,
} from "@repo/features/admin-account-wire";
import type {
  AdminAttentionAccount,
  AdminDayDetail,
  AdminReliability,
  AdminUserDetail,
  AdminUserList,
  AdminWorkspaceDetail,
  AdminWorkspaceList,
  AdminWorkspaceOwner,
  AdminWorkspaceRow,
} from "@repo/features/admin-answer-wire";
import type { AdminBilling } from "@repo/features/admin-billing-wire";
import {
  ADMIN_LIMIT_UNIT,
  ADMIN_TOOL_LOADING,
  ADMIN_TURN_PIPELINE,
  type AdminCatalog,
} from "@repo/features/admin-catalog-wire";
import { type AdminCost, SECONDS_LIST_PRICE } from "@repo/features/admin-cost-wire";
import { ACTIVITY_FEATURE, MEANINGFUL_ACTION } from "@repo/features/admin-overview-vocabulary";
import {
  ADMIN_ATTENTION_KIND,
  ADMIN_DAY_PARAM,
  ADMIN_METRICS_SCOPE,
  ADMIN_METRICS_SCOPE_PARAM,
  ADMIN_METRICS_WINDOW_DEFAULT,
  ADMIN_METRICS_WINDOW_PARAM,
  ADMIN_MONTH_PARAM,
  ADMIN_USER_ID_PARAM,
  ADMIN_USERS_SEARCH_PARAM,
  ADMIN_WORKSPACE_ID_PARAM,
  ADMIN_WORKSPACES_KIND,
  ADMIN_WORKSPACES_KIND_PARAM,
  adminMetricsScope,
  adminMetricsWindow,
  adminWorkspacesKind,
} from "@repo/features/admin-wire";
import {
  AGENT_FAILURE,
  AGENT_RUNTIME,
  AGENT_STATUS,
  CONTEXT_WINDOW,
} from "@repo/features/agent-wire";
import { AUTOMATION_RUN_REASON } from "@repo/features/automation-wire";
import { GITHUB_INSTALLATION_STATUS } from "@repo/features/github-installation-wire";
import { INTEGRATION_ROW_STATUS } from "@repo/features/integration-row-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { FAST_ACCESS, PROVIDER_KEY_STATUS } from "@repo/features/provider-key-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";

type Query = Readonly<Record<string, string>>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const CALENDAR_DAYS = 371;

const USERS_LIMIT = 100;

const USERS_TOTAL = 643;

const INCLUDED_USD = 10;

interface Person {
  readonly id: string;
  readonly name: string;
  readonly admin: boolean;
  readonly activeDays: number;
  readonly joinedDaysAgo: number;
}

const ADA: Person = {
  id: "user-ada",
  name: "Ada Lovelace",
  admin: true,
  activeDays: 24,
  joinedDaysAgo: 212,
};

const PEOPLE: readonly Person[] = [
  ADA,
  { id: "user-grace", name: "Grace Hopper", admin: false, activeDays: 26, joinedDaysAgo: 198 },
  { id: "user-maya", name: "Maya Okafor", admin: false, activeDays: 27, joinedDaysAgo: 176 },
  { id: "user-alan", name: "Alan Turing", admin: false, activeDays: 21, joinedDaysAgo: 160 },
  {
    id: "user-katherine",
    name: "Katherine Johnson",
    admin: false,
    activeDays: 19,
    joinedDaysAgo: 131,
  },
  { id: "user-theo", name: "Theo Lindqvist", admin: false, activeDays: 17, joinedDaysAgo: 118 },
  { id: "user-edsger", name: "Edsger Dijkstra", admin: false, activeDays: 14, joinedDaysAgo: 96 },
  { id: "user-priya", name: "Priya Raman", admin: false, activeDays: 12, joinedDaysAgo: 83 },
  { id: "user-barbara", name: "Barbara Liskov", admin: false, activeDays: 9, joinedDaysAgo: 61 },
  { id: "user-ken", name: "Ken Thompson", admin: false, activeDays: 6, joinedDaysAgo: 34 },
  {
    id: "user-margaret",
    name: "Margaret Hamilton",
    admin: false,
    activeDays: 4,
    joinedDaysAgo: 12,
  },
  { id: "user-dennis", name: "Dennis Ritchie", admin: false, activeDays: 2, joinedDaysAgo: 3 },
];

const ADMIN_ACCOUNTS = 3;

const PRIYA_KEY_INVALID_HOURS = 30;

const KEN_LINEAR_EXPIRED_HOURS = 9;

function personOf(id: string): Person {
  return PEOPLE.find((person) => person.id === id) ?? ADA;
}

function keptByScope(query: Query): (person: Person) => boolean {
  const all = adminMetricsScope(query[ADMIN_METRICS_SCOPE_PARAM]) === ADMIN_METRICS_SCOPE.ALL;

  return (person) => all || !person.admin;
}

function emailOf(person: Person): string {
  return `${person.id.replace("user-", "")}@example.com`;
}

function owner(person: Person): AdminWorkspaceOwner {
  return {
    id: person.id,
    name: person.name,
    email: emailOf(person),
    image: null,
    admin: person.admin,
  };
}

function dayKey(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

function trailingDays(now: number, days: number): readonly string[] {
  return Array.from({ length: days }, (_, index) => dayKey(now - (days - 1 - index) * DAY));
}

function weekdayWeight(day: string): number {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();

  return weekday === 0 || weekday === 6 ? 0.45 : 1;
}

function wobble(day: string, spread: number): number {
  const seed = Number(day.replaceAll("-", "")) % 97;

  return 1 + (((seed * 37) % 11) - 5) * spread;
}

function windowOf(query: Query): number {
  return adminMetricsWindow(query[ADMIN_METRICS_WINDOW_PARAM]) ?? ADMIN_METRICS_WINDOW_DEFAULT;
}

function rounded(value: number, places = 2): number {
  const scale = 10 ** places;

  return Math.round(value * scale) / scale;
}

interface StagedWorkspace {
  readonly id: string;
  readonly name: string;
  readonly owner: string;
  readonly members: readonly string[];
  readonly installation: string | null;
  readonly suspended: boolean;
  readonly chargeable: boolean;
  readonly agentsWeek: number;
  readonly usageUsd: number;
  readonly createdDaysAgo: number;
}

const SHARED_WORKSPACES: readonly StagedWorkspace[] = [
  {
    id: "workspace-relay",
    name: "Relay",
    owner: "user-grace",
    members: ["user-grace", "user-alan", "user-ada", "user-katherine", "user-theo", "user-priya"],
    installation: "relay-dev",
    suspended: false,
    chargeable: true,
    agentsWeek: 64,
    usageUsd: 38.4,
    createdDaysAgo: 190,
  },
  {
    id: "workspace-atlas",
    name: "Atlas",
    owner: "user-maya",
    members: ["user-maya", "user-edsger", "user-barbara"],
    installation: "atlas-labs",
    suspended: false,
    chargeable: false,
    agentsWeek: 41,
    usageUsd: 22.75,
    createdDaysAgo: 170,
  },
  {
    id: "workspace-northwind",
    name: "Northwind",
    owner: "user-katherine",
    members: ["user-katherine", "user-ken", "user-margaret", "user-dennis"],
    installation: "northwind-hq",
    suspended: false,
    chargeable: false,
    agentsWeek: 27,
    usageUsd: 14.1,
    createdDaysAgo: 120,
  },
  {
    id: "workspace-bramble",
    name: "Bramble",
    owner: "user-theo",
    members: ["user-theo", "user-priya"],
    installation: null,
    suspended: false,
    chargeable: false,
    agentsWeek: 9,
    usageUsd: 6.2,
    createdDaysAgo: 101,
  },
  {
    id: "workspace-ledgerline",
    name: "Ledgerline",
    owner: "user-edsger",
    members: ["user-edsger", "user-alan"],
    installation: "ledgerline",
    suspended: true,
    chargeable: false,
    agentsWeek: 0,
    usageUsd: 1.3,
    createdDaysAgo: 88,
  },
];

function personalWorkspace(person: Person): StagedWorkspace {
  return {
    id: person === ADA ? "workspace-personal" : `workspace-personal-${person.id}`,
    name: person.name,
    owner: person.id,
    members: [person.id],
    installation: person.id.replace("user-", ""),
    suspended: false,
    chargeable: false,
    agentsWeek: Math.round(person.activeDays * 0.9),
    usageUsd: rounded(person.activeDays * 0.55),
    createdDaysAgo: person.joinedDaysAgo,
  };
}

const WORKSPACES: readonly StagedWorkspace[] = [
  ...SHARED_WORKSPACES,
  ...PEOPLE.map(personalWorkspace),
];

function isPersonal(workspace: StagedWorkspace): boolean {
  return workspace.id.startsWith("workspace-personal");
}

function workspaceRow(workspace: StagedWorkspace, now: number): AdminWorkspaceRow {
  return {
    id: workspace.id,
    name: workspace.name,
    personal: isPersonal(workspace),
    owner: owner(personOf(workspace.owner)),
    members: workspace.members.length,
    installations:
      workspace.installation === null
        ? []
        : [
            {
              login: workspace.installation,
              status: workspace.suspended
                ? GITHUB_INSTALLATION_STATUS.SUSPENDED
                : GITHUB_INSTALLATION_STATUS.ACTIVE,
            },
          ],
    tasksWeek: Math.round(workspace.agentsWeek * 0.45),
    agentsWeek: workspace.agentsWeek,
    prsMergedWeek: Math.round(workspace.agentsWeek * 0.38),
    createdAt: now - workspace.createdDaysAgo * DAY,
  };
}

const TOOLS = [
  ["start_agent", "Start a coding agent on a task, on its description or a prompt.", 1_840],
  ["message_agent", "Send another agent of the workspace a message.", 960],
  ["read_task", "Read one task by its id or its key.", 720],
  ["edit_description", "Add a point to a task's description or replace text in it.", 1_310],
  ["inbox_post", "Post a message, or an ask, to the developer's Inbox.", 2_260],
  ["open_pull_request", "Open the pull request for a branch the agent pushed.", 880],
  ["search_memory", "Search the facts and conventions the workspace kept.", 540],
  ["show_page", "Show an interactive HTML page in the agent's transcript.", 1_120],
] as const;

const PROMPTS = [
  {
    label: "Coding agent",
    source: "agent-instructions",
    sections: [
      [null, "You are a coding agent working on one task in the developer's repository."],
      [
        "Your task",
        "Read the task's description first. Work on a branch cut from the default branch, and keep each change to one logical piece of work.",
      ],
      [
        "Pull requests",
        "Open a pull request once the change is tested, and say in it how you checked it.",
      ],
      [
        "Reaching the developer",
        "Post in the Inbox when you need a decision or have something ready to review. Put everything essential in your last message.",
      ],
    ],
  },
  {
    label: "Manager",
    source: "manager-instructions",
    sections: [
      [null, "You are a Manager: you plan work and start coding agents on it."],
      [
        "Your agents",
        "Start one agent per pull request, and check on each through its messages rather than by polling.",
      ],
      ["Asks", "Ask the developer only for what blocks work, one question per thread."],
    ],
  },
  {
    label: "Chief of Staff",
    source: "chief-of-staff-instructions",
    sections: [
      [null, "You are the Chief of Staff: you route the developer's requests to their Managers."],
      ["Your Managers", "Hand each request to the Manager whose project it belongs to."],
    ],
  },
] as const;

function sectionText(heading: string | null, body: string): string {
  return heading === null ? `${body}\n` : `\n## ${heading}\n\n${body}\n`;
}

const LIMITS = [
  ["Agents", "Turn time limit", "AGENT_TURN_LIMIT_MS", ADMIN_LIMIT_UNIT.DURATION_MS, 90 * MINUTE],
  ["Agents", "Agents at work per account", "AGENTS_AT_WORK_MAX", ADMIN_LIMIT_UNIT.COUNT, 12],
  [
    "Agents",
    "Idle sandbox stop",
    "SANDBOX_IDLE_STOP_MS",
    ADMIN_LIMIT_UNIT.DURATION_MS,
    15 * MINUTE,
  ],
  ["Automations", "Runs per day", "AUTOMATION_DAILY_RUNS", ADMIN_LIMIT_UNIT.COUNT, 48],
  ["Automations", "Runs at once", "AUTOMATION_CONCURRENT_RUNS", ADMIN_LIMIT_UNIT.COUNT, 4],
  ["Inbox", "Open asks per thread", "INBOX_OPEN_ASKS", ADMIN_LIMIT_UNIT.COUNT, 1],
] as const;

export function stagedAdminCatalog(now: number): AdminCatalog {
  return {
    generatedAt: now,
    tools: TOOLS.map(([name, description, definitionChars], index) => ({
      name,
      description,
      inputSchema: JSON.stringify({ type: "object", properties: {} }, null, 2),
      definitionChars,
      loading: index < 5 ? ADMIN_TOOL_LOADING.FIRST_TURN : ADMIN_TOOL_LOADING.SEARCH,
      gate: null,
    })),
    prompts: PROMPTS.map((prompt) => ({
      label: prompt.label,
      source: prompt.source,
      chars: prompt.sections.reduce(
        (sum, [heading, body]) => sum + sectionText(heading, body).length,
        0,
      ),
      sections: prompt.sections.map(([heading, body]) => ({
        heading,
        chars: sectionText(heading, body).length,
      })),
      text: prompt.sections.map(([heading, body]) => sectionText(heading, body)).join(""),
    })),
    limits: LIMITS.map(([group, label, constant, unit, value]) => ({
      group,
      label,
      constant,
      unit,
      value,
    })),
    pipeline: ADMIN_TURN_PIPELINE.VERCEL_QUEUES,
  };
}

const COST_MODELS = [
  { model: "anthropic/claude-opus-5.5", share: 0.58, priced: true },
  { model: "anthropic/claude-sonnet-5.5", share: 0.21, priced: true },
  { model: "openai/gpt-6.1-sol", share: 0.14, priced: true },
  { model: "google/gemini-4-pro", share: 0.05, priced: true },
  { model: "cursor/composer-2.5", share: 0.02, priced: false },
] as const;

const COST_HARNESSES = [
  { runtime: AGENT_RUNTIME.CLAUDE_CODE, share: 0.79 },
  { runtime: AGENT_RUNTIME.CODEX, share: 0.14 },
  { runtime: AGENT_RUNTIME.GEMINI, share: 0.05 },
  { runtime: AGENT_RUNTIME.CURSOR, share: 0.02 },
] as const;

const TOKENS_PER_USD = 260_000;

export function stagedAdminCost(query: Query, now: number): AdminCost {
  const windowDays = windowOf(query);
  const days = trailingDays(now, windowDays);

  const daily = days.map((day, index) => {
    const ramp = 0.75 + (0.25 * index) / Math.max(1, windowDays - 1);
    const weight = weekdayWeight(day) * wobble(day, 0.04) * ramp;

    return {
      day,
      agents: rounded(118 * weight),
      app: rounded(9.4 * weight),
      dictation: rounded(0.62 * weight),
    };
  });

  const spendUsd = rounded(
    daily.reduce((sum, day) => sum + day.agents + day.app + day.dictation, 0),
  );

  const recent = daily.slice(-7).reduce((sum, day) => sum + day.agents + day.app, 0);
  const prior = daily.slice(-14, -7).reduce((sum, day) => sum + day.agents + day.app, 0);
  const mergedPullRequests = Math.round(windowDays * 9.1);
  const unpricedTokens = Math.round(spendUsd * 0.02 * TOKENS_PER_USD);

  return {
    generatedAt: now,
    windowDays,
    catalogAvailable: true,
    totals: {
      spendUsd,
      trend: { days: 7, recent: rounded(recent), prior: rounded(prior) },
      unpricedTokens,
    },
    perAccount: {
      accounts: 45,
      meanUsd: rounded(spendUsd / 45),
      medianUsd: rounded((spendUsd / 45) * 0.62),
    },
    perMergedPullRequest: { mergedPullRequests, spendUsd: rounded(spendUsd / mergedPullRequests) },
    daily,
    byModel: COST_MODELS.map(({ model, share, priced }) => ({
      model,
      spendUsd: priced ? rounded(spendUsd * share) : null,
      pricedTokens: priced ? Math.round(spendUsd * share * TOKENS_PER_USD) : 0,
      unpricedTokens: priced ? 0 : unpricedTokens,
    })),
    byHarness: COST_HARNESSES.map(({ runtime, share }) => ({
      runtime,
      spendUsd: rounded(spendUsd * share),
      pricedTokens: Math.round(spendUsd * share * TOKENS_PER_USD),
      unpricedTokens: runtime === AGENT_RUNTIME.CURSOR ? unpricedTokens : 0,
    })),
    topAccounts: PEOPLE.slice(0, 8).map((person, index) => {
      const share = (0.16 - index * 0.016) * (windowDays / 30);
      const accountSpend = rounded((spendUsd * share) / (windowDays / 30));
      const merged = Math.round(person.activeDays * 1.4 * (windowDays / 30));

      return {
        ...owner(person),
        spendUsd: accountSpend,
        unpricedTokens: index === 3 ? Math.round(unpricedTokens * 0.4) : 0,
        mergedPullRequests: merged,
        spendPerMergedPullRequestUsd: merged === 0 ? null : rounded(accountSpend / merged),
      };
    }),
    prices: SECONDS_LIST_PRICE,
  };
}

function monthOf(at: number): string {
  return dayKey(at).slice(0, 7);
}

function monthsBack(now: number, count: number): readonly string[] {
  const date = new Date(now);

  return Array.from({ length: count }, (_, back) =>
    monthOf(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - back, 1)),
  );
}

function monthScale(month: string, months: readonly string[]): number {
  const back = Math.max(0, months.indexOf(month));

  return back === 0 ? 0.68 : 1 - back * 0.12;
}

function wouldRefuse(
  workspace: StagedWorkspace,
  month: string,
  currentMonth: string,
  usageUsd: number,
): boolean {
  return month === currentMonth && !workspace.chargeable && usageUsd > INCLUDED_USD;
}

function billingFigures(usageUsd: number) {
  return {
    usageUsd: rounded(usageUsd),
    includedUsd: INCLUDED_USD,
    billableUsd: rounded(Math.max(0, usageUsd - INCLUDED_USD)),
  };
}

export function stagedAdminBilling(query: Query, now: number): AdminBilling {
  const months = monthsBack(now, 4);
  const currentMonth = months[0] ?? monthOf(now);
  const asked = query[ADMIN_MONTH_PARAM];
  const month = asked !== undefined && months.includes(asked) ? asked : currentMonth;
  const scale = monthScale(month, months);

  const workspaces = WORKSPACES.map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    personal: isPersonal(workspace),
    wouldRefuse: wouldRefuse(workspace, month, currentMonth, workspace.usageUsd * scale),
    ...billingFigures(workspace.usageUsd * scale),
  })).sort((one, other) => other.usageUsd - one.usageUsd);

  return {
    generatedAt: now,
    month,
    currentMonth,
    months: [...months],
    includedUsd: INCLUDED_USD,
    totals: {
      usageUsd: rounded(workspaces.reduce((sum, each) => sum + each.usageUsd, 0)),
      billableUsd: rounded(workspaces.reduce((sum, each) => sum + each.billableUsd, 0)),
      workspacesOver: workspaces.filter((each) => each.billableUsd > 0).length,
    },
    workspaces,
  };
}

function attentionAccount(
  person: Person,
  brokenSince: number,
  problems: AdminAttentionAccount["problems"],
  failedAgents: number,
): AdminAttentionAccount {
  return { ...owner(person), brokenSince, problems, failedAgents };
}

export function stagedAdminReliability(query: Query, now: number): AdminReliability {
  const windowDays = windowOf(query);
  const days = trailingDays(now, windowDays);
  const scale = windowDays / 30;

  return {
    generatedAt: now,
    windowDays,
    headline: {
      appTurns: { failed: Math.round(37 * scale), total: Math.round(18_420 * scale) },
      agentRuns: { failed: Math.round(42 * scale), total: Math.round(1_328 * scale) },
      abandonedTurns: Math.round(12 * scale),
      automationRuns: {
        failed: Math.round(6 * scale),
        total: Math.round(310 * scale),
        skipped: Math.round(14 * scale),
      },
    },
    daily: days.map((day) => ({
      day,
      appTurns: rounded(0.002 * wobble(day, 0.15), 4),
      agentRuns: rounded(0.032 * wobble(day, 0.12), 4),
      automationRuns: weekdayWeight(day) < 1 ? null : rounded(0.019 * wobble(day, 0.2), 4),
    })),
    agentFailures: [
      { failure: AGENT_FAILURE.MODEL, count: Math.round(14 * scale) },
      { failure: AGENT_FAILURE.SANDBOX, count: Math.round(10 * scale) },
      { failure: AGENT_FAILURE.GITHUB, count: Math.round(7 * scale) },
      { failure: AGENT_FAILURE.PROVIDER_KEY, count: Math.round(6 * scale) },
      { failure: AGENT_FAILURE.CONTEXT_OVERFLOW, count: Math.round(5 * scale) },
    ],
    agentHarnesses: [
      {
        runtime: AGENT_RUNTIME.CLAUDE_CODE,
        runs: { failed: Math.round(24 * scale), total: Math.round(980 * scale) },
        failures: [
          { failure: AGENT_FAILURE.MODEL, count: Math.round(9 * scale) },
          { failure: AGENT_FAILURE.SANDBOX, count: Math.round(8 * scale) },
          { failure: AGENT_FAILURE.GITHUB, count: Math.round(7 * scale) },
        ],
      },
      {
        runtime: AGENT_RUNTIME.CODEX,
        runs: { failed: Math.round(11 * scale), total: Math.round(214 * scale) },
        failures: [
          { failure: AGENT_FAILURE.PROVIDER_KEY, count: Math.round(6 * scale) },
          { failure: AGENT_FAILURE.MODEL, count: Math.round(5 * scale) },
        ],
      },
      {
        runtime: AGENT_RUNTIME.GEMINI,
        runs: { failed: Math.round(6 * scale), total: Math.round(96 * scale) },
        failures: [{ failure: AGENT_FAILURE.CONTEXT_OVERFLOW, count: Math.round(5 * scale) }],
      },
      {
        runtime: AGENT_RUNTIME.CURSOR,
        runs: { failed: Math.round(1 * scale), total: Math.round(38 * scale) },
        failures: [{ failure: AGENT_FAILURE.SANDBOX, count: Math.round(1 * scale) }],
      },
    ],
    automationReasons: [
      { reason: AUTOMATION_RUN_REASON.DAILY_CAP, skipped: Math.round(9 * scale), failed: 0 },
      { reason: AUTOMATION_RUN_REASON.CONCURRENCY, skipped: Math.round(5 * scale), failed: 0 },
      { reason: AUTOMATION_RUN_REASON.MODEL, skipped: 0, failed: Math.round(4 * scale) },
      { reason: null, skipped: 0, failed: Math.round(2 * scale) },
    ],
    attention: {
      total: 3,
      limit: 20,
      accounts: [
        attentionAccount(
          personOf("user-edsger"),
          now - 3 * DAY,
          [
            {
              kind: ADMIN_ATTENTION_KIND.GITHUB_INSTALLATION,
              status: GITHUB_INSTALLATION_STATUS.SUSPENDED,
              since: now - 3 * DAY,
            },
          ],
          4,
        ),
        attentionAccount(
          personOf("user-priya"),
          now - PRIYA_KEY_INVALID_HOURS * HOUR,
          [
            {
              kind: ADMIN_ATTENTION_KIND.PROVIDER_KEY,
              provider: MODEL_PROVIDER.OPENAI,
              status: PROVIDER_KEY_STATUS.INVALID,
              since: now - PRIYA_KEY_INVALID_HOURS * HOUR,
            },
          ],
          2,
        ),
        attentionAccount(
          personOf("user-ken"),
          now - KEN_LINEAR_EXPIRED_HOURS * HOUR,
          [
            {
              kind: ADMIN_ATTENTION_KIND.INTEGRATION,
              provider: INTEGRATION_PROVIDER.LINEAR,
              status: INTEGRATION_ROW_STATUS.EXPIRED,
              since: now - KEN_LINEAR_EXPIRED_HOURS * HOUR,
            },
          ],
          0,
        ),
      ],
    },
    systemHealth: {
      database: { reachable: true, latencyMs: 4 },
      integrations: [
        { key: "github", label: "GitHub", configured: true },
        { key: "slack", label: "Slack", configured: true },
        { key: "linear", label: "Linear", configured: true },
        { key: "notion", label: "Notion", configured: true },
        { key: "sentry", label: "Sentry", configured: true },
        { key: "google", label: "Google", configured: true },
      ],
    },
  };
}

function lastSeenOf(person: Person, now: number): number {
  return now - Math.round((30 - person.activeDays) * 2.5 + 1) * HOUR;
}

export function stagedAdminUsers(query: Query, now: number): AdminUserList {
  const windowDays = windowOf(query);
  const search = query[ADMIN_USERS_SEARCH_PARAM];
  const sought = (search ?? "").trim().toLowerCase();

  const kept = keptByScope(query);
  const hidesAdmins = !kept(ADA);

  const found = PEOPLE.filter(
    (person) =>
      kept(person) &&
      (sought === "" ||
        person.name.toLowerCase().includes(sought) ||
        emailOf(person).includes(sought)),
  );

  return {
    generatedAt: now,
    windowDays,
    total: sought === "" ? USERS_TOTAL - (hidesAdmins ? ADMIN_ACCOUNTS : 0) : found.length,
    limit: USERS_LIMIT,
    search,
    signIn: { accounts: USERS_TOTAL, methods: { google: 288, github: 341, other: 14 } },
    rows: found.map((person) => ({
      ...owner(person),
      createdAt: now - person.joinedDaysAgo * DAY,
      activeDays: Math.min(windowDays, Math.round((person.activeDays * windowDays) / 30)),
      lastActiveDay: dayKey(lastSeenOf(person, now)),
      lastSeenAt: lastSeenOf(person, now),
      favorite: person.id === "user-grace",
    })),
  };
}

export function stagedAdminWorkspaces(query: Query, now: number): AdminWorkspaceList {
  const kind = adminWorkspacesKind(query[ADMIN_WORKSPACES_KIND_PARAM]);
  const search = query[ADMIN_USERS_SEARCH_PARAM];
  const sought = (search ?? "").trim().toLowerCase();

  const kept = keptByScope(query);

  const rows = (kind === ADMIN_WORKSPACES_KIND.ALL ? WORKSPACES : SHARED_WORKSPACES)
    .filter((workspace) => workspace.members.some((id) => kept(personOf(id))))
    .filter((workspace) => sought === "" || workspace.name.toLowerCase().includes(sought))
    .map((workspace) => workspaceRow(workspace, now));

  return {
    generatedAt: now,
    activityDays: 7,
    kind,
    search,
    total: rows.length,
    limit: USERS_LIMIT,
    summary: {
      shared: SHARED_WORKSPACES.length,
      sharedActiveWeek: SHARED_WORKSPACES.filter((workspace) => workspace.agentsWeek > 0).length,
      invitations: { accepted: 23, pending: 4, expired: 3, settled: 26, acceptanceRate: 23 / 26 },
      github: { sharedWithActive: 3, sharedWithSuspended: 1, activeShare: 3 / 4 },
    },
    rows,
  };
}

export function stagedAdminWorkspace(query: Query, now: number): AdminWorkspaceDetail | undefined {
  const workspace = WORKSPACES.find(
    (workspace) => workspace.id === query[ADMIN_WORKSPACE_ID_PARAM],
  );

  if (workspace === undefined) return undefined;

  const months = monthsBack(now, 4);
  const currentMonth = months[0] ?? monthOf(now);

  return {
    generatedAt: now,
    activityDays: 7,
    workspace: workspaceRow(workspace, now),
    members: workspace.members.map((id, index) => ({
      account: owner(personOf(id)),
      role:
        id === workspace.owner
          ? WORKSPACE_ROLE.OWNER
          : index === 1
            ? WORKSPACE_ROLE.ADMIN
            : WORKSPACE_ROLE.MEMBER,
      joinedAt: now - (workspace.createdDaysAgo - index * 9) * DAY,
    })),
    billing: {
      currentMonth,
      months: months.map((month) => ({
        month,
        ...billingFigures(workspace.usageUsd * monthScale(month, months)),
      })),
      wouldRefuse: wouldRefuse(
        workspace,
        currentMonth,
        currentMonth,
        workspace.usageUsd * monthScale(currentMonth, months),
      ),
      members: workspace.members.map((id, index) => ({
        userId: id,
        account: owner(personOf(id)),
        usageUsd: rounded((workspace.usageUsd * 0.68) / (index + 1.6)),
      })),
    },
  };
}

function calendar(now: number, person: Person, rate: number) {
  return trailingDays(now, CALENDAR_DAYS).map((day, index) => ({
    day,
    count:
      CALENDAR_DAYS - index > person.joinedDaysAgo
        ? 0
        : Math.round(rate * weekdayWeight(day) * wobble(day, 0.15)),
  }));
}

export function stagedAdminUser(query: Query, now: number): AdminUserDetail | undefined {
  const person = PEOPLE.find((person) => person.id === query[ADMIN_USER_ID_PARAM]);

  if (person === undefined) return undefined;

  const windowDays = windowOf(query);
  const days = trailingDays(now, windowDays);
  const rate = person.activeDays / 30;
  const lastSeenAt = lastSeenOf(person, now);
  const firstActiveDay = dayKey(now - person.joinedDaysAgo * DAY);
  const lastActiveDay = dayKey(lastSeenAt);
  const activeDaysWindow = Math.min(windowDays, Math.round(person.activeDays * (windowDays / 30)));
  const actionsCalendar = calendar(now, person, 6 * rate);
  const callsCalendar = calendar(now, person, 140 * rate);

  const mine = WORKSPACES.filter((workspace) => workspace.members.includes(person.id));

  return {
    generatedAt: now,
    windowDays,
    account: {
      ...owner(person),
      createdAt: now - person.joinedDaysAgo * DAY,
      signInMethods: ["github"],
      supportAccessUntil: null,
    },
    actions: {
      daily: days.map((day) => {
        const weight = weekdayWeight(day) * wobble(day, 0.1) * rate;

        return {
          day,
          [MEANINGFUL_ACTION.TASKS_CREATED]: Math.round(2 * weight),
          [MEANINGFUL_ACTION.DESCRIPTION_REVISIONS]: Math.round(5 * weight),
          [MEANINGFUL_ACTION.AGENTS_STARTED]: Math.round(4 * weight),
        };
      }),
      calendarDaily: actionsCalendar,
      actionsTrend: { days: 7, recent: Math.round(70 * rate), prior: Math.round(62 * rate) },
      activeDaysWindow,
      activeDaysTrend: { days: 7, recent: Math.min(7, Math.round(6 * rate)), prior: 5 },
      currentStreakDays: Math.max(1, Math.round(4 * rate)),
      firstActiveDay,
      lastActiveDay,
    },
    activity: {
      daily: days.map((day) => ({
        day,
        calls: Math.round(140 * rate * weekdayWeight(day) * wobble(day, 0.1)),
      })),
      calendarDaily: callsCalendar.map(({ day, count }) => ({ day, calls: count })),
      usageTrend: { days: 7, recent: Math.round(820 * rate), prior: Math.round(740 * rate) },
      activeDaysWindow,
      activeDaysTrend: { days: 7, recent: Math.min(7, Math.round(6 * rate)), prior: 5 },
      currentStreakDays: Math.max(1, Math.round(4 * rate)),
      callsWindow: Math.round(140 * rate * windowDays * 0.84),
      allTime: {
        activeDays: Math.round(person.joinedDaysAgo * rate * 0.8),
        firstActiveDay,
        lastActiveDay,
        calls: Math.round(140 * rate * person.joinedDaysAgo * 0.7),
      },
    },
    support: {
      lastSeenAt,
      totals: {
        tasksCreated: Math.round(person.joinedDaysAgo * rate * 1.6),
        agentsStarted: Math.round(person.joinedDaysAgo * rate * 3.1),
        agentsFailed: Math.round(person.joinedDaysAgo * rate * 0.09),
        agentsRead: Math.round(person.joinedDaysAgo * rate * 2.7),
        pullRequestsOpened: Math.round(person.joinedDaysAgo * rate * 1.9),
        pullRequestsMerged: Math.round(person.joinedDaysAgo * rate * 1.5),
      },
      recentAgents: [
        {
          hours: 2,
          repository: "relay/web",
          status: AGENT_STATUS.RUNNING,
          pr: ADMIN_PULL_REQUEST.OPEN,
        },
        {
          hours: 7,
          repository: "relay/api",
          status: AGENT_STATUS.COMPLETED,
          pr: ADMIN_PULL_REQUEST.MERGED,
        },
        {
          hours: 26,
          repository: "relay/web",
          status: AGENT_STATUS.FAILED,
          pr: ADMIN_PULL_REQUEST.NONE,
        },
        {
          hours: 49,
          repository: null,
          status: AGENT_STATUS.COMPLETED,
          pr: ADMIN_PULL_REQUEST.NONE,
        },
      ].map(({ hours, repository, status, pr }, index) => ({
        id: `5c1e2a90-0000-4000-8000-00000000000${index}`,
        createdAt: now - hours * HOUR,
        repository,
        model: "anthropic/claude-opus-5.5",
        effort: EFFORT.HIGH,
        contextWindow: CONTEXT_WINDOW.STANDARD,
        status,
        failure: status === AGENT_STATUS.FAILED ? AGENT_FAILURE.SANDBOX : null,
        pullRequest: pr,
      })),
      workspaces: mine.map((workspace) => ({
        id: workspace.id,
        name: workspace.name,
        kind: isPersonal(workspace) ? ADMIN_WORKSPACE_KIND.PERSONAL : ADMIN_WORKSPACE_KIND.SHARED,
        role: workspace.owner === person.id ? WORKSPACE_ROLE.OWNER : WORKSPACE_ROLE.MEMBER,
        memberCount: workspace.members.length,
        github:
          workspace.installation === null
            ? []
            : [
                workspace.suspended
                  ? GITHUB_INSTALLATION_STATUS.SUSPENDED
                  : GITHUB_INSTALLATION_STATUS.ACTIVE,
              ],
      })),
      providerKeys: [
        {
          provider: MODEL_PROVIDER.ANTHROPIC,
          status: PROVIDER_KEY_STATUS.VERIFIED,
          statusAt: now - 6 * HOUR,
          fastAccess: FAST_ACCESS.ENABLED,
        },
        ...(person.id === "user-priya"
          ? [
              {
                provider: MODEL_PROVIDER.OPENAI,
                status: PROVIDER_KEY_STATUS.INVALID,
                statusAt: now - PRIYA_KEY_INVALID_HOURS * HOUR,
                fastAccess: FAST_ACCESS.NOT_ENABLED,
              },
            ]
          : []),
      ],
      connections: [
        person.id === "user-ken"
          ? {
              provider: INTEGRATION_PROVIDER.LINEAR,
              status: INTEGRATION_ROW_STATUS.EXPIRED,
              at: now - KEN_LINEAR_EXPIRED_HOURS * HOUR,
            }
          : {
              provider: INTEGRATION_PROVIDER.LINEAR,
              status: INTEGRATION_ROW_STATUS.CONNECTED,
              at: now - 40 * DAY,
            },
        {
          provider: INTEGRATION_PROVIDER.SENTRY,
          status: INTEGRATION_ROW_STATUS.CONNECTED,
          at: now - 22 * DAY,
        },
      ],
      defaults: {
        model: "anthropic/claude-opus-5.5",
        effort: EFFORT.HIGH,
        contextWindow: CONTEXT_WINDOW.STANDARD,
        experiments: [],
      },
      failures: [
        { kind: ADMIN_FAILURE_KIND.AGENT, at: now - 26 * HOUR, reason: AGENT_FAILURE.SANDBOX },
      ],
    },
    sandboxUsage: {
      month: monthOf(now),
      workspaces: mine.map((workspace) => ({
        id: workspace.id,
        name: workspace.name,
        personal: isPersonal(workspace),
        usageUsd: rounded((workspace.usageUsd * 0.68) / workspace.members.length),
      })),
    },
  };
}

export function stagedAdminDay(query: Query, now: number): AdminDayDetail {
  const day = query[ADMIN_DAY_PARAM] ?? dayKey(now);
  const weight = weekdayWeight(day) * wobble(day, 0.1);
  const active = PEOPLE.filter(keptByScope(query)).slice(0, weight < 1 ? 5 : 9);

  const accounts = active.map((person, index) => ({
    ...owner(person),
    counts: {
      tasksCreated: Math.max(0, Math.round((4 - index * 0.4) * weight)),
      descriptionRevisions: Math.max(0, Math.round((9 - index * 0.8) * weight)),
      agentsStarted: Math.max(1, Math.round((8 - index * 0.7) * weight)),
      inboxAnswered: Math.max(0, Math.round((5 - index * 0.5) * weight)),
      automationRuns: index % 3 === 0 ? 2 : 0,
    },
  }));

  const total = (pick: (counts: (typeof accounts)[number]["counts"]) => number) =>
    accounts.reduce((sum, account) => sum + pick(account.counts), 0);

  const calls = active.map((person, index) => ({
    ...owner(person),
    calls: Math.round((310 - index * 26) * weight),
  }));

  return {
    generatedAt: now,
    day,
    limit: 50,
    activity: {
      features: {
        [ACTIVITY_FEATURE.AGENTS_STARTED]: total((counts) => counts.agentsStarted),
        [ACTIVITY_FEATURE.DESCRIPTION_REVISIONS]: total((counts) => counts.descriptionRevisions),
        [ACTIVITY_FEATURE.INBOX_ANSWERED]: total((counts) => counts.inboxAnswered),
        [ACTIVITY_FEATURE.AUTOMATION_RUNS]: total((counts) => counts.automationRuns),
      },
      activeDevelopers: accounts.length,
      accounts,
    },
    totals: { accounts: calls.length, calls: calls.reduce((sum, each) => sum + each.calls, 0) },
    accounts: calls,
  };
}
