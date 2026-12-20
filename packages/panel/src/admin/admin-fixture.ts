import type { AdminMetrics, AdminRetentionCohort } from "@repo/features/admin-answer-wire";
import {
  ACTIVITY_FEATURE,
  AGENT_ORIGIN,
  FUNNEL_STEP,
  REACH_FEATURE,
} from "@repo/features/admin-overview-vocabulary";
import {
  ADMIN_METRICS_SCOPE,
  ADMIN_METRICS_SCOPE_PARAM,
  ADMIN_METRICS_WINDOW_DEFAULT,
  ADMIN_METRICS_WINDOW_PARAM,
  ADMIN_READ,
  ADMIN_REFUSED,
  type AdminReadAnswer,
  type AdminReadParams,
  adminMetricsScope,
  adminMetricsWindow,
} from "@repo/features/admin-wire";
import { type AdminReads, adminReadsAnswering } from "./admin-doors.js";
import {
  stagedAdminBilling,
  stagedAdminCatalog,
  stagedAdminCost,
  stagedAdminDay,
  stagedAdminReliability,
  stagedAdminUser,
  stagedAdminUsers,
  stagedAdminWorkspace,
  stagedAdminWorkspaces,
} from "./admin-fixture-pages.js";
import type { ViewerAccount } from "./chrome/page-header.js";

const NOW = Date.parse("2026-10-24T09:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const ACCOUNT_ID = "user-ada";

function trailingDays(now: number, days: number): readonly string[] {
  return Array.from({ length: days }, (_, index) =>
    new Date(now - (days - 1 - index) * DAY).toISOString().slice(0, 10),
  );
}

function wave(index: number, base: number, step: number): number {
  const weekend = index % 7 === 5 || index % 7 === 6;

  return Math.round((base + index * step) * (weekend ? 0.4 : 1) + ((index * 7) % 5));
}

function cohorts(now: number): AdminRetentionCohort[] {
  const weeks = 6;

  return Array.from({ length: weeks }, (_, cohort) => {
    const size = 18 + cohort * 4;
    const reached = weeks - cohort;

    return {
      weekStart: new Date(now - (weeks - cohort) * 7 * DAY).toISOString().slice(0, 10),
      size,
      cells: Array.from({ length: reached }, (_, offset) => {
        const activeAccounts = offset === 0 ? size : Math.round(size * (0.62 - offset * 0.07));

        return {
          offset,
          activeAccounts,
          share: activeAccounts / size,
          inProgress: offset === reached - 1,
        };
      }),
    };
  });
}

function topAccount(now: number, id: string, name: string, activeDays: number, admin = false) {
  return {
    id,
    name,
    email: `${id.replace("user-", "")}@example.com`,
    image: null,
    admin,
    activeDays,
    tasks: activeDays * 2,
    agents: activeDays * 3,
    prsMerged: activeDays,
    lastSeenAt: now - activeDays * HOUR,
  };
}

const ADMIN_ACCOUNTS = 3;

const NON_ADMIN_ACCOUNTS = 640;

function adminMetrics(query: Readonly<Record<string, string>>, now: number): AdminMetrics {
  const windowDays =
    adminMetricsWindow(query[ADMIN_METRICS_WINDOW_PARAM]) ?? ADMIN_METRICS_WINDOW_DEFAULT;

  const adminsHidden =
    adminMetricsScope(query[ADMIN_METRICS_SCOPE_PARAM]) !== ADMIN_METRICS_SCOPE.ALL;

  const activeIn = (monthly: number) =>
    Math.min(windowDays, Math.max(1, Math.round((monthly * windowDays) / 30)));

  const days = trailingDays(now, windowDays);
  const retention = { weeks: 6, cohorts: cohorts(now) };

  const funnel = [
    [FUNNEL_STEP.SIGNED_UP, 64],
    [FUNNEL_STEP.GITHUB_CONNECTED, 51],
    [FUNNEL_STEP.CREATED_TASK, 43],
    [FUNNEL_STEP.STARTED_AGENT, 27],
    [FUNNEL_STEP.OPENED_PR, 19],
    [FUNNEL_STEP.MERGED_PR, 14],
  ] as const;

  const dailySignups = days.map((day, index) => ({ day, count: wave(index, 1, 0.08) }));
  const signedUp = dailySignups.reduce((sum, day) => sum + day.count, 0);

  const reach = [
    [REACH_FEATURE.TASKS, 38],
    [REACH_FEATURE.AGENTS, 33],
    [REACH_FEATURE.INBOX, 26],
    [REACH_FEATURE.INTEGRATIONS, 29],
    [REACH_FEATURE.AUTOMATIONS, 9],
  ] as const;

  const activeDevelopers = adminsHidden ? 42 : 42 + ADMIN_ACCOUNTS;

  const topAccounts = [
    topAccount(now, "user-maya", "Maya Okafor", activeIn(27)),
    topAccount(now, ACCOUNT_ID, "Ada Lovelace", activeIn(24), true),
    topAccount(now, "user-grace", "Grace Hopper", activeIn(22)),
    topAccount(now, "user-theo", "Theo Lindqvist", activeIn(19)),
    topAccount(now, "user-priya", "Priya Raman", activeIn(12)),
  ];

  return {
    generatedAt: now,
    windowDays,
    users: {
      total: adminsHidden ? NON_ADMIN_ACCOUNTS : NON_ADMIN_ACCOUNTS + ADMIN_ACCOUNTS,
      newInWindow: signedUp,
      signupTrend: { days: 7, recent: 18, prior: 14 },
      dailySignups,
    },
    overview: {
      headline: {
        activeDevelopers: { days: 7, recent: activeDevelopers, prior: 37 },
        tasksCreated: { days: 7, recent: 96, prior: 81 },
        agentsStarted: { days: 7, recent: 214, prior: 188 },
        prsMerged: { days: 7, recent: 71, prior: 66 },
        prsOpened: { opened: 102, merged: 64 },
      },
      agentOrigins: {
        agentsStarted: 214,
        origins: (
          [
            [AGENT_ORIGIN.AUTOMATION, 37],
            [AGENT_ORIGIN.SLACK, 18],
            [AGENT_ORIGIN.AGENT, 63],
            [AGENT_ORIGIN.HAND, 96],
          ] as const
        ).map(([origin, agents]) => ({ origin, agents, share: agents / 214 })),
      },
      activity: {
        daily: days.map((day, index) => ({
          day,
          [ACTIVITY_FEATURE.AGENTS_STARTED]: wave(index, 20, 0.6),
          [ACTIVITY_FEATURE.DESCRIPTION_REVISIONS]: wave(index, 34, 0.5),
          [ACTIVITY_FEATURE.INBOX_ANSWERED]: wave(index, 15, 0.4),
          [ACTIVITY_FEATURE.AUTOMATION_RUNS]: wave(index, 4, 0.2),
        })),
        trend: { days: 7, recent: 1840, prior: 1622 },
      },
      funnel: funnel.map(([step, monthly]) => {
        const accounts = Math.round((signedUp * monthly) / 64);

        return { step, accounts, share: signedUp === 0 ? null : accounts / signedUp };
      }),
      reach: {
        activeDevelopers,
        features: reach.map(([feature, developers]) => ({
          feature,
          developers,
          share: developers / activeDevelopers,
        })),
      },
      topAccounts: adminsHidden ? topAccounts.filter((account) => !account.admin) : topAccounts,
      retention,
    },
    retention,
  };
}

type AdminQuery = Readonly<Record<string, string>>;

type StagedRead = (query: AdminQuery, now: number) => AdminReadAnswer;

function answered<Answer>(read: (query: AdminQuery, now: number) => Answer): StagedRead {
  return (query, now) => ({ answer: read(query, now) });
}

function answeredIfFound<Answer>(
  read: (query: AdminQuery, now: number) => Answer | undefined,
): StagedRead {
  return (query, now) => {
    const answer = read(query, now);

    return answer === undefined ? { refused: ADMIN_REFUSED.MISSING } : { answer };
  };
}

const STAGED_READS: Readonly<Record<AdminReadParams["procedure"], StagedRead>> = {
  [ADMIN_READ.METRICS]: answered(adminMetrics),
  [ADMIN_READ.CATALOG]: answered((_query, now) => stagedAdminCatalog(now)),
  [ADMIN_READ.COST]: answered(stagedAdminCost),
  [ADMIN_READ.BILLING]: answered(stagedAdminBilling),
  [ADMIN_READ.RELIABILITY]: answered(stagedAdminReliability),
  [ADMIN_READ.USERS]: answered(stagedAdminUsers),
  [ADMIN_READ.USER]: answeredIfFound(stagedAdminUser),
  [ADMIN_READ.WORKSPACES]: answered(stagedAdminWorkspaces),
  [ADMIN_READ.WORKSPACE]: answeredIfFound(stagedAdminWorkspace),
  [ADMIN_READ.DAY]: answered(stagedAdminDay),
};

function adminReadAt({ procedure, query }: AdminReadParams, now: number): AdminReadAnswer {
  return STAGED_READS[procedure](query, now);
}

export function fixtureAdminRead(params: AdminReadParams): AdminReadAnswer {
  return adminReadAt(params, NOW);
}

export function demoAdminRead(params: AdminReadParams): AdminReadAnswer {
  return adminReadAt(params, Date.now());
}

export interface AdminFixture {
  readonly reads: AdminReads;
  readonly viewer: ViewerAccount;
}

export const ADMIN_FIXTURE: AdminFixture = {
  reads: adminReadsAnswering(
    async (params) => fixtureAdminRead(params),
    async () => true,
  ),
  viewer: { name: "Ada Lovelace", email: "ada@example.com", image: undefined },
};
