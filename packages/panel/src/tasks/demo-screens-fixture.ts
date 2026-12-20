import {
  BILLING_TOKEN_SOURCE,
  type BillingActivityAnswer,
  type BillingTokensAnswer,
} from "@repo/features/billing-wire";
import {
  type DayRange,
  dayOf,
  dayStart,
  monthRange,
  previousMonth,
  rangeDays,
  rangeThrough,
} from "@repo/features/day-range";
import { LIVE_READ } from "@repo/features/live-wire";
import { catalogIdOf, providerOf } from "@repo/features/model-label";
import { MODEL_PROVIDER, type ModelProvider } from "@repo/features/models-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_STATUS } from "@repo/features/provider-key-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppIntegrationTools,
  type AppProviderKeys,
  type AppStateSnapshot,
  RUN_PROFILE,
} from "@repo/host/app-state";
import type { PortActKind, PortActPayload, PortActResult } from "@repo/host/contract";
import { FIXTURE_AGENT_IDS, FIXTURE_DEMO_MANAGED_AGENTS } from "@repo/host/fixture-inbox";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ACTIVE_DAYS = 200;

const CALENDAR_DAYS = 371;

const USAGE_MONTHS = 6;

const DEMO_MEMBER = {
  DANIEL: "user-ada",
  GRACE: "user-grace",
  ALAN: "user-alan",
} as const;

const DEMO_REPOSITORY = { RELAY: "daniel/relay", LEDGER: "daniel/ledger" } as const;

const MODEL = {
  OPUS: "anthropic/claude-opus-5.5",
  SONNET: "anthropic/claude-sonnet-5.5",
  CODEX: "openai/gpt-6.1-sol",
} as const;

interface DailyTokens {
  readonly userId: string;
  readonly model: string;
  readonly turns: number;
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  readonly listPriceMicroUsd: number;
}

const DAILY_TOKENS: readonly DailyTokens[] = [
  {
    userId: DEMO_MEMBER.DANIEL,
    model: MODEL.OPUS,
    turns: 9,
    inputTokens: 1_900_000,
    cachedInputTokens: 1_650_000,
    outputTokens: 42_000,
    listPriceMicroUsd: 2_280_000,
  },
  {
    userId: DEMO_MEMBER.DANIEL,
    model: MODEL.SONNET,
    turns: 6,
    inputTokens: 900_000,
    cachedInputTokens: 780_000,
    outputTokens: 21_000,
    listPriceMicroUsd: 640_000,
  },
  {
    userId: DEMO_MEMBER.GRACE,
    model: MODEL.OPUS,
    turns: 7,
    inputTokens: 1_300_000,
    cachedInputTokens: 1_120_000,
    outputTokens: 30_000,
    listPriceMicroUsd: 1_560_000,
  },
  {
    userId: DEMO_MEMBER.GRACE,
    model: MODEL.CODEX,
    turns: 4,
    inputTokens: 600_000,
    cachedInputTokens: 480_000,
    outputTokens: 18_000,
    listPriceMicroUsd: 450_000,
  },
  {
    userId: DEMO_MEMBER.ALAN,
    model: MODEL.SONNET,
    turns: 3,
    inputTokens: 500_000,
    cachedInputTokens: 430_000,
    outputTokens: 12_000,
    listPriceMicroUsd: 350_000,
  },
];

const DAILY_SANDBOX_MINUTES = [
  { userId: DEMO_MEMBER.DANIEL, minutes: 40 },
  { userId: DEMO_MEMBER.GRACE, minutes: 28 },
  { userId: DEMO_MEMBER.ALAN, minutes: 12 },
] as const;

const DAILY_ACTIVITY = [
  { userId: DEMO_MEMBER.DANIEL, agentsStarted: 1.6, pullRequestsMerged: 0.9 },
  { userId: DEMO_MEMBER.GRACE, agentsStarted: 1, pullRequestsMerged: 0.6 },
  { userId: DEMO_MEMBER.ALAN, agentsStarted: 0.45, pullRequestsMerged: 0.25 },
] as const;

const REPOSITORY_SHARES = [
  { repository: DEMO_REPOSITORY.RELAY, share: 0.58 },
  { repository: DEMO_REPOSITORY.LEDGER, share: 0.37 },
  { repository: null, share: 0.05 },
] as const;

const SOURCE_SHARES = [
  { source: BILLING_TOKEN_SOURCE.INTERACTIVE, share: 0.52, agentsPerDay: 0.9 },
  { source: BILLING_TOKEN_SOURCE.MANAGER, share: 0.36, agentsPerDay: 0.2 },
  { source: BILLING_TOKEN_SOURCE.AUTOMATION, share: 0.12, agentsPerDay: 0.35 },
] as const;

const DANIEL_AGENTS = [
  {
    agentId: FIXTURE_AGENT_IDS.INVITES,
    title: "Build teammate invitations",
    repository: DEMO_REPOSITORY.RELAY,
    userId: DEMO_MEMBER.DANIEL,
    share: 0.3,
  },
  {
    agentId: FIXTURE_AGENT_IDS.ROUNDING,
    title: "Fix ledger rounding",
    repository: DEMO_REPOSITORY.LEDGER,
    userId: DEMO_MEMBER.DANIEL,
    share: 0.18,
  },
  {
    agentId: FIXTURE_AGENT_IDS.DIGEST,
    title: "Send the weekly digest",
    repository: DEMO_REPOSITORY.RELAY,
    userId: DEMO_MEMBER.DANIEL,
    share: 0.12,
  },
] as const;

const TEAMMATE_SHARES = [
  { userId: DEMO_MEMBER.ALAN, share: 0.45 },
  { userId: DEMO_MEMBER.GRACE, share: 0.34 },
  { userId: DEMO_MEMBER.GRACE, share: 0.21 },
] as const;

const TEAMMATE_AGENTS = FIXTURE_DEMO_MANAGED_AGENTS.slice(-TEAMMATE_SHARES.length).flatMap(
  (agent, index) => {
    const held = TEAMMATE_SHARES[index];

    return held === undefined
      ? []
      : [
          {
            agentId: agent.id,
            title: agent.title,
            repository: DEMO_REPOSITORY.RELAY,
            ...held,
          },
        ];
  },
);

const MEMBER_AGENTS = [...DANIEL_AGENTS, ...TEAMMATE_AGENTS];

const MANAGED_WORKSPACE = "workspace-personal";

interface Scope {
  readonly member: string | undefined;
  readonly ownOnly: boolean;
}

function inScope(userId: string, scope: Scope): boolean {
  return (
    (scope.member === undefined || userId === scope.member) &&
    (!scope.ownOnly || userId === DEMO_MEMBER.DANIEL)
  );
}

function scopeOf(asked: { readonly workspaceId: string; readonly userId?: string }): Scope {
  return { member: asked.userId, ownOnly: asked.workspaceId !== MANAGED_WORKSPACE };
}

function today(): string {
  return dayOf(new Date());
}

function dayWeight(day: string, last: string): number {
  const at = dayStart(day).getTime();
  const ago = (dayStart(last).getTime() - at) / DAY;

  if (ago < 0 || ago > ACTIVE_DAYS) return 0;
  const weekday = dayStart(day).getUTCDay();
  const weekend = weekday === 0 || weekday === 6;
  const ramp = 1 - (ago / ACTIVE_DAYS) * 0.6;
  const noise = 0.8 + ((Math.round(at / DAY) * 7_919) % 5) * 0.1;

  return (weekend ? 0.2 : 1) * ramp * noise;
}

function rangeAsked(asked: { month?: string; from?: string; to?: string }): DayRange {
  if (asked.from !== undefined && asked.to !== undefined) return { from: asked.from, to: asked.to };
  const last = today();

  return rangeThrough(monthRange(asked.month ?? last.slice(0, 7)), last);
}

function usageMonths(): readonly string[] {
  return Array.from({ length: USAGE_MONTHS }).reduce<readonly string[]>(
    (months) => [...months, previousMonth(months.at(-1) ?? "")],
    [today().slice(0, 7)],
  );
}

function counted(
  counts: {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cachedInputTokens: number;
  },
  scale: number,
) {
  return {
    inputTokens: Math.round(counts.inputTokens * scale),
    outputTokens: Math.round(counts.outputTokens * scale),
    cachedInputTokens: Math.round(counts.cachedInputTokens * scale),
  };
}

function summed(
  rows: readonly {
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly cachedInputTokens: number;
  }[],
) {
  return {
    inputTokens: rows.reduce((sum, row) => sum + row.inputTokens, 0),
    outputTokens: rows.reduce((sum, row) => sum + row.outputTokens, 0),
    cachedInputTokens: rows.reduce((sum, row) => sum + row.cachedInputTokens, 0),
  };
}

function demoTokensAnswer(
  range: DayRange,
  scope: Scope,
  provider: ModelProvider | undefined,
): BillingTokensAnswer {
  const last = today();
  const days = rangeDays(range);
  const weights = days.map((day) => dayWeight(day, last));
  const scale = weights.reduce((sum, weight) => sum + weight, 0);

  const picked = DAILY_TOKENS.filter(
    (row) =>
      inScope(row.userId, scope) &&
      (provider === undefined || providerOf(catalogIdOf(row.model)) === provider),
  );

  const rows = picked.map((row) => ({
    userId: row.userId,
    model: row.model,
    turns: Math.round(row.turns * scale),
    ...counted(row, scale),
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    listPriceMicroUsd: Math.round(row.listPriceMicroUsd * scale),
  }));

  const total = summed(rows);
  const turns = rows.reduce((sum, row) => sum + row.turns, 0);
  const allTurns = DAILY_TOKENS.reduce((sum, row) => sum + row.turns, 0) * scale;
  const turnShare = turns / Math.max(1, allTurns);
  const shown = total.inputTokens + total.outputTokens > 0;

  return {
    month: range.to.slice(0, 7),
    from: range.from,
    to: range.to,
    months: usageMonths(),
    generatedAt: Date.now(),
    days: picked.flatMap((row) =>
      days.flatMap((day, at) => {
        const tokens = Math.round((row.inputTokens + row.outputTokens) * (weights[at] ?? 0));

        return tokens === 0 ? [] : [{ day, userId: row.userId, model: row.model, tokens }];
      }),
    ),
    sandboxDays: DAILY_SANDBOX_MINUTES.filter((row) => inScope(row.userId, scope)).flatMap((row) =>
      SOURCE_SHARES.flatMap(({ source, share }) =>
        days.flatMap((day, at) => {
          const billedMinutes = Math.round(row.minutes * share * (weights[at] ?? 0));

          return billedMinutes === 0 ? [] : [{ day, userId: row.userId, source, billedMinutes }];
        }),
      ),
    ),
    repositories: shown
      ? REPOSITORY_SHARES.map(({ repository, share }) => ({
          repository,
          ...counted(total, share),
        }))
      : [],
    sources: shown
      ? SOURCE_SHARES.map(({ source, share, agentsPerDay }) => ({
          source,
          agents: Math.max(1, Math.round(agentsPerDay * scale * turnShare)),
          turns: Math.max(1, Math.round(turns * share)),
          ...counted(total, share),
        }))
      : [],
    agents: MEMBER_AGENTS.flatMap(({ share, ...agent }) => {
      const theirs = summed(rows.filter((row) => row.userId === agent.userId));

      return theirs.inputTokens === 0 ? [] : [{ ...agent, ...counted(theirs, share) }];
    }),
    rows,
  };
}

function demoCalendar(rate: number): BillingActivityAnswer["calendar"] {
  const last = today();

  return Array.from({ length: CALENDAR_DAYS }, (_, at) => {
    const day = dayOf(new Date(dayStart(last).getTime() - (CALENDAR_DAYS - 1 - at) * DAY));

    return { day, agentsStarted: Math.round(rate * dayWeight(day, last) * 1.4) };
  });
}

function demoActivityAnswer(range: DayRange, scope: Scope): BillingActivityAnswer {
  const last = today();
  const scale = rangeDays(range).reduce((sum, day) => sum + dayWeight(day, last), 0);

  const picked = DAILY_ACTIVITY.filter((row) => inScope(row.userId, scope));

  const members = picked.map((row) => ({
    userId: row.userId,
    agentsStarted: Math.round(row.agentsStarted * scale),
    pullRequestsMerged: Math.round(row.pullRequestsMerged * scale),
  }));

  const agentsStarted = members.reduce((sum, row) => sum + row.agentsStarted, 0);
  const pullRequestsMerged = members.reduce((sum, row) => sum + row.pullRequestsMerged, 0);
  const rate = picked.reduce((sum, row) => sum + row.agentsStarted, 0);

  return {
    month: range.to.slice(0, 7),
    from: range.from,
    to: range.to,
    agentsStarted,
    pullRequestsMerged,
    generatedAt: Date.now(),
    calendar: demoCalendar(rate),
    members,
    repositories:
      agentsStarted === 0
        ? []
        : REPOSITORY_SHARES.map(({ repository, share }) => ({
            repository,
            agentsStarted: Math.round(agentsStarted * share),
            pullRequestsMerged: Math.round(pullRequestsMerged * share),
          })),
  };
}

export function demoScreensActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (profile !== RUN_PROFILE.DEMO) return undefined;

  if (kind === ACT_KIND.WORKSPACE_BILLING_TOKENS) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is the tokens read's.
    const asked = payload as PortActPayload<typeof ACT_KIND.WORKSPACE_BILLING_TOKENS>;

    return { answer: demoTokensAnswer(rangeAsked(asked), scopeOf(asked), asked.provider) };
  }

  if (kind === ACT_KIND.WORKSPACE_BILLING_ACTIVITY) {
    // SAFETY: as above, the kind is the activity read's.
    const asked = payload as PortActPayload<typeof ACT_KIND.WORKSPACE_BILLING_ACTIVITY>;

    return { answer: demoActivityAnswer(rangeAsked(asked), scopeOf(asked)) };
  }

  return undefined;
}

const LANDED = Date.now();

const DEMO_PROVIDER_KEYS: AppProviderKeys = {
  [DEMO_MEMBER.DANIEL]: {
    rows: {
      keys: [],
      subscriptions: [
        {
          provider: MODEL_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
          hint: "…7c2e",
          addedAt: LANDED - 34 * DAY,
          status: PROVIDER_KEY_STATUS.VERIFIED,
          statusAt: LANDED - 6 * MINUTE,
          forAgents: true,
          id: "demo-subscription-claude",
          position: 0,
          usageWindows: [
            { usedPercent: 38, windowMins: 5 * 60, resetsAt: LANDED + 2 * HOUR + 14 * MINUTE },
            { usedPercent: 61, windowMins: 7 * 24 * 60, resetsAt: LANDED + 3 * DAY + 5 * HOUR },
          ],
          usageHeardAt: LANDED - 4 * MINUTE,
        },
        {
          provider: MODEL_PROVIDER.OPENAI,
          kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          hint: "…a41f",
          addedAt: LANDED - 19 * DAY,
          status: PROVIDER_KEY_STATUS.VERIFIED,
          statusAt: LANDED - 11 * MINUTE,
          forAgents: true,
          id: "demo-subscription-chatgpt",
          position: 0,
          email: "daniel@example.com",
          usageWindows: [
            { usedPercent: 22, windowMins: 5 * 60, resetsAt: LANDED + 3 * HOUR + 40 * MINUTE },
            { usedPercent: 47, windowMins: 7 * 24 * 60, resetsAt: LANDED + 5 * DAY + 2 * HOUR },
          ],
          usageHeardAt: LANDED - 9 * MINUTE,
        },
      ],
    },
  },
};

const PERSONAL_NOTION = "notion-2";

const PERSONAL_NOTION_TOOLS = {
  rows: {
    tools: [
      { name: "search", description: "Search the pages and databases you can open" },
      { name: "fetch", description: "Read a page or database by its link" },
      { name: "create-pages", description: "Create pages under a parent you choose" },
      { name: "update-page", description: "Change a page's properties or content" },
    ],
  },
};

const LAID_TOOLS = new WeakMap<AppIntegrationTools, AppIntegrationTools>();

function demoIntegrationTools(held: AppIntegrationTools): AppIntegrationTools {
  const kept = LAID_TOOLS.get(held);

  if (kept !== undefined) return kept;
  const laid = { ...held, [PERSONAL_NOTION]: PERSONAL_NOTION_TOOLS };
  LAID_TOOLS.set(held, laid);

  return laid;
}

export function demoScreensAppState(state: AppStateSnapshot): AppStateSnapshot {
  if (state.run.profile !== RUN_PROFILE.DEMO) return state;

  return {
    ...state,
    [LIVE_READ.PROVIDER_KEYS]: DEMO_PROVIDER_KEYS,
    [LIVE_READ.INTEGRATION_TOOLS]: demoIntegrationTools(state[LIVE_READ.INTEGRATION_TOOLS]),
  };
}
