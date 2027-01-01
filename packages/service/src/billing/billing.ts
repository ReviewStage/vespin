import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase, WorkspaceDatabase } from "@repo/database/core/scoped-db";
import {
  openableUsageManagers,
  type UsageManager,
  type UsageScope,
} from "@repo/database/models/usage-scope";
import {
  earliestWorkspaceAgent,
  workspaceAgentsStarted,
  workspaceAgentsStartedByDay,
  workspaceMergedPullRequests,
} from "@repo/database/models/workspace-activity";
import {
  type WorkspaceTokenTotal,
  workspaceTokenTotals,
} from "@repo/database/models/workspace-token-usage";
import {
  BILLING_PLAN_PAYERS,
  BILLING_RANGE_MAX_DAYS,
  type BillingActivityAnswer,
  type BillingActivityRequest,
  type BillingBreakdownAnswer,
  type BillingDailyUsageAnswer,
  type BillingMemberUsageAnswer,
  type BillingPlanPayer,
  type BillingRangeRequest,
  type BillingSessionAnswer,
  type BillingStatusAnswer,
  type BillingTokenSource,
  type BillingTokensAnswer,
  PRIVATE_WORK,
} from "@repo/features/billing-wire";
import {
  cappedRange,
  type DayRange,
  dayIn,
  dayStartIn,
  lastDays,
  monthRange,
  namedZoneOrUtc,
  rangeDays,
  shiftedDay,
} from "@repo/features/day-range";
import { catalogIdOf, providerOf } from "@repo/features/model-label";
import { standardModelIdOf } from "@repo/features/models-wire";
import { managesWorkspace } from "@repo/features/workspace-role";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { Clock, type DateTime, Effect } from "effect";
import { workspaceAs } from "../accounts/workspace-access.js";
import { costOfTurns } from "../agents/coder-host/usage.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { ModelCatalog, type OfferedModel } from "../providers/model-catalog.js";

export const billingStatus = Effect.fn("web/billingStatus")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<BillingStatusAnswer, HostedRefusal, DatabaseServices> {
  yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);

  return {
    live: false,
    setUp: false,
    blocked: false,
    usage: [],
    includedMicroUsd: 0,
    owedMicroUsd: 0,
  };
});

export const billingMemberUsage = Effect.fn("web/billingMemberUsage")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<BillingMemberUsageAnswer, HostedRefusal, DatabaseServices> {
  yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);

  return { live: false, members: [] };
});

function utcMonthName(instant: Date): string {
  return instant.toISOString().slice(0, 7);
}

function utcMonthStart(month: string): Date {
  return new Date(`${month}-01T00:00:00Z`);
}

function monthsBetween(from: string, through: string): readonly string[] {
  const months: string[] = [];

  for (
    let at = utcMonthStart(from);
    at <= utcMonthStart(through);
    at = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1))
  ) {
    months.push(utcMonthName(at));
  }

  return months.toReversed();
}

function offeredMonths(earliest: string, current: string, read: string): readonly string[] {
  return [...new Set([...monthsBetween(earliest, current), read])].toSorted().toReversed();
}

export const billingDailyUsage = Effect.fn("web/billingDailyUsage")(function* (
  db: MemberDatabase,
  workspaceId: string,
  month: string | undefined,
): Effect.fn.Return<BillingDailyUsageAnswer, HostedRefusal, DatabaseServices> {
  yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);
  const now = yield* Clock.currentTimeMillis;
  const current = utcMonthName(new Date(now));
  const read = month ?? current;

  return {
    live: false,
    month: read,
    months: offeredMonths(current, current, read),
    generatedAt: now,
    days: [],
  };
});

function privateWorkId(payerId: string): string {
  return `private-work:${payerId}`;
}

function privateWorkAgent(payerId: string) {
  return {
    agentId: privateWorkId(payerId),
    title: PRIVATE_WORK,
    repository: null,
    privateWork: true,
    userId: payerId,
  };
}

const PRIVATE_WORK_REPOSITORY = { repository: PRIVATE_WORK, privateWork: true };

export const billingBreakdown = Effect.fn("web/billingBreakdown")(function* (
  db: MemberDatabase,
  workspaceId: string,
  month: string | undefined,
): Effect.fn.Return<BillingBreakdownAnswer, HostedRefusal, DatabaseServices> {
  yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);
  const now = yield* Clock.currentTimeMillis;

  return { month: month ?? utcMonthName(new Date(now)), repositories: [], agents: [] };
});

type TokenRow = BillingTokensAnswer["rows"][number];

const MICRO_USD_PER_USD = 1_000_000;

function shownModel(row: WorkspaceTokenTotal): string | null {
  return row.model !== null && row.fastRefused ? standardModelIdOf(row.model) : row.model;
}

function pricedTokenRow(row: WorkspaceTokenTotal, offered: readonly OfferedModel[]): TokenRow {
  const usage = {
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    cachedInputTokens: row.cachedInputTokens,
    reasoningTokens: row.reasoningTokens,
    cacheWriteTokens: row.cacheWriteTokens,
  };

  const usd = costOfTurns([{ model: row.model, fastRefused: row.fastRefused, usage }], offered);

  return {
    userId: row.userId,
    model: shownModel(row),
    turns: row.turns,
    ...usage,
    listPriceMicroUsd: usd === undefined ? null : Math.round(usd * MICRO_USD_PER_USD),
  };
}

function mergedTokenRows(rows: readonly TokenRow[]): readonly TokenRow[] {
  const merged = new Map<string, Map<string | null, TokenRow>>();

  for (const row of rows) {
    const ofMember = merged.get(row.userId) ?? new Map<string | null, TokenRow>();
    const held = ofMember.get(row.model);

    ofMember.set(
      row.model,
      held === undefined
        ? row
        : {
            ...row,
            turns: held.turns + row.turns,
            inputTokens: held.inputTokens + row.inputTokens,
            outputTokens: held.outputTokens + row.outputTokens,
            cachedInputTokens: held.cachedInputTokens + row.cachedInputTokens,
            cacheWriteTokens: held.cacheWriteTokens + row.cacheWriteTokens,
            reasoningTokens: held.reasoningTokens + row.reasoningTokens,
            listPriceMicroUsd:
              held.listPriceMicroUsd === null || row.listPriceMicroUsd === null
                ? null
                : held.listPriceMicroUsd + row.listPriceMicroUsd,
          },
    );
    merged.set(row.userId, ofMember);
  }

  return [...merged.values()].flatMap((ofMember) => [...ofMember.values()]);
}

const TOP_TOKEN_AGENTS = 5;

type TokenDay = BillingTokensAnswer["days"][number];

type TokenRepository = BillingTokensAnswer["repositories"][number];

type TokenSource = NonNullable<BillingTokensAnswer["sources"]>[number];

type TokenAgent = BillingTokensAnswer["agents"][number];

interface TokenCounts {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
}

function tokensOf(row: TokenCounts): number {
  return row.inputTokens + row.outputTokens;
}

function addedCounts<Row extends TokenCounts>(held: Row, row: TokenCounts): Row {
  return {
    ...held,
    inputTokens: held.inputTokens + row.inputTokens,
    outputTokens: held.outputTokens + row.outputTokens,
    cachedInputTokens: held.cachedInputTokens + row.cachedInputTokens,
  };
}

interface PricedTokens {
  unpricedTokens: number;
  listPriceMicroUsd: number | null;
}

function addedPrice(
  held: PricedTokens,
  row: WorkspaceTokenTotal,
  offered: readonly OfferedModel[],
): PricedTokens {
  const priced = pricedTokenRow(row, offered).listPriceMicroUsd;

  return {
    unpricedTokens: held.unpricedTokens + (priced === null ? tokensOf(row) : 0),
    listPriceMicroUsd:
      priced === null ? held.listPriceMicroUsd : (held.listPriceMicroUsd ?? 0) + priced,
  };
}

function tokenDays(totals: readonly WorkspaceTokenTotal[]): readonly TokenDay[] {
  const byDay = new Map<string, Map<string, Map<string | null, number>>>();

  for (const row of totals) {
    const ofDay = byDay.get(row.day) ?? new Map<string, Map<string | null, number>>();
    const ofMember = ofDay.get(row.userId) ?? new Map<string | null, number>();
    const model = shownModel(row);

    ofMember.set(model, (ofMember.get(model) ?? 0) + tokensOf(row));
    ofDay.set(row.userId, ofMember);
    byDay.set(row.day, ofDay);
  }

  return [...byDay].flatMap(([day, ofDay]) =>
    [...ofDay].flatMap(([userId, ofMember]) =>
      [...ofMember].map(([model, tokens]) => ({ day, userId, model, tokens })),
    ),
  );
}

function tokenRepositories(totals: readonly WorkspaceTokenTotal[]): readonly TokenRepository[] {
  const byKey = new Map<string | null, TokenRepository>();

  for (const row of totals) {
    const key = row.withheld ? PRIVATE_WORK : (row.repository?.toLowerCase() ?? null);

    const held = byKey.get(key) ?? {
      ...(row.withheld ? PRIVATE_WORK_REPOSITORY : { repository: row.repository }),
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
    };

    byKey.set(key, addedCounts(held, row));
  }

  return [...byKey.values()].toSorted((a, b) => tokensOf(b) - tokensOf(a));
}

function tokenSources(totals: readonly WorkspaceTokenTotal[]): readonly TokenSource[] {
  const bySource = new Map<
    BillingTokenSource,
    {
      agents: Set<string>;
      turns: number;
      inputTokens: number;
      outputTokens: number;
      cachedInputTokens: number;
    }
  >();

  for (const row of totals) {
    const held = bySource.get(row.source) ?? {
      agents: new Set<string>(),
      turns: 0,
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
    };

    held.agents.add(row.agentId);
    bySource.set(row.source, {
      ...addedCounts(held, row),
      agents: held.agents,
      turns: held.turns + row.turns,
    });
  }

  return [...bySource.entries()]
    .map(([source, held]) => ({
      source,
      agents: held.agents.size,
      turns: held.turns,
      inputTokens: held.inputTokens,
      outputTokens: held.outputTokens,
      cachedInputTokens: held.cachedInputTokens,
    }))
    .toSorted((a, b) => tokensOf(b) - tokensOf(a));
}

function topTokenAgents(totals: readonly WorkspaceTokenTotal[]): readonly TokenAgent[] {
  const byAgent = new Map<string, TokenAgent>();

  for (const row of totals) {
    const shown = row.withheld
      ? privateWorkAgent(row.userId)
      : {
          agentId: row.agentId,
          title: row.title,
          repository: row.repository,
          userId: row.userId,
        };

    const held = byAgent.get(shown.agentId) ?? {
      ...shown,
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
    };

    byAgent.set(shown.agentId, addedCounts(held, row));
  }

  return [...byAgent.values()]
    .toSorted((a, b) => tokensOf(b) - tokensOf(a))
    .slice(0, TOP_TOKEN_AGENTS);
}

type TokenManager = NonNullable<BillingTokensAnswer["managers"]>[number];

function tokenManagers(
  totals: readonly WorkspaceTokenTotal[],
  openable: readonly UsageManager[],
  offered: readonly OfferedModel[],
  includeAgents: boolean,
): readonly TokenManager[] {
  const managers = new Map(openable.map((manager) => [manager.id, manager]));
  const byManager = new Map<string, TokenManager>();
  const agentsOf = new Map<string, Set<string>>();

  for (const row of totals) {
    if (row.managerId === null) continue;

    if (!includeAgents && row.agentId !== row.managerId) continue;
    const manager = row.withheld ? undefined : managers.get(row.managerId);

    const shown =
      manager === undefined
        ? {
            agentId: privateWorkId(row.userId),
            title: PRIVATE_WORK,
            privateWork: true,
            userId: row.userId,
          }
        : { agentId: manager.id, title: manager.title, userId: manager.userId };

    const held = byManager.get(shown.agentId) ?? {
      ...shown,
      agents: 0,
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      unpricedTokens: 0,
      listPriceMicroUsd: null,
    };

    const agents = agentsOf.get(shown.agentId) ?? new Set<string>();
    agentsOf.set(shown.agentId, agents.add(row.agentId));

    byManager.set(shown.agentId, {
      ...addedCounts(held, row),
      agents: agents.size,
      ...addedPrice(held, row, offered),
    });
  }

  return [...byManager.values()].toSorted((a, b) => tokensOf(b) - tokensOf(a));
}

type TokenPlan = NonNullable<BillingTokensAnswer["plans"]>[number];

const PLAN_PAYERS: ReadonlySet<string> = new Set(BILLING_PLAN_PAYERS);

function isPlanPayer(payer: string | null): payer is BillingPlanPayer {
  return payer !== null && PLAN_PAYERS.has(payer);
}

function tokenPlans(
  totals: readonly WorkspaceTokenTotal[],
  offered: readonly OfferedModel[],
): readonly TokenPlan[] {
  const byMember = new Map<string, Map<BillingPlanPayer, TokenPlan>>();

  for (const row of totals) {
    const { payer } = row;

    if (!isPlanPayer(payer)) continue;
    const ofMember = byMember.get(row.userId) ?? new Map<BillingPlanPayer, TokenPlan>();

    const held = ofMember.get(payer) ?? {
      userId: row.userId,
      payer,
      tokens: 0,
      unpricedTokens: 0,
      listPriceMicroUsd: null,
    };

    ofMember.set(payer, {
      ...held,
      tokens: held.tokens + tokensOf(row),
      ...addedPrice(held, row, offered),
    });
    byMember.set(row.userId, ofMember);
  }

  return [...byMember.values()].flatMap((ofMember) => [...ofMember.values()]);
}

type BillingWindow = Omit<BillingRangeRequest, "workspaceId">;

type ActivityWindow = Omit<BillingActivityRequest, "workspaceId">;

interface ReadWindow extends DayRange {
  readonly month: string;
  readonly start: Date;
  readonly end: Date;
  readonly zone: DateTime.TimeZone.Named;
}

function monthIn(instant: Date, zone: DateTime.TimeZone.Named): string {
  return dayIn(instant, zone).slice(0, 7);
}

function readWindow(asked: BillingWindow, now: number): ReadWindow {
  const zone = namedZoneOrUtc(asked.timeZone);

  const range =
    asked.from !== undefined && asked.to !== undefined
      ? cappedRange({ from: asked.from, to: asked.to }, BILLING_RANGE_MAX_DAYS)
      : monthRange(asked.month ?? monthIn(new Date(now), zone));

  return {
    ...range,
    month: range.to.slice(0, 7),
    start: dayStartIn(range.from, zone),
    end: dayStartIn(shiftedDay(range.to, 1), zone),
    zone,
  };
}

const usageScopeOf = Effect.fn("web/usageScopeOf")(function* (
  scoped: WorkspaceDatabase,
  asked: ActivityWindow,
  openable: readonly UsageManager[],
): Effect.fn.Return<UsageScope, HostedRefusal> {
  const managerId = asked.managerAgentId ?? null;

  if (managerId !== null && !openable.some((manager) => manager.id === managerId)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return {
    member: managesWorkspace(scoped.workspace) ? (asked.userId ?? null) : scoped.userId,
    managerId,
    includeAgents: asked.includeAgents ?? true,
  };
});

export const billingTokens = Effect.fn("web/billingTokens")(function* (
  db: MemberDatabase,
  workspaceId: string,
  asked: BillingWindow,
): Effect.fn.Return<BillingTokensAnswer, HostedRefusal, DatabaseServices | ModelCatalog> {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);
  const now = yield* Clock.currentTimeMillis;
  const managers = yield* hostedStoreOrUnavailable(openableUsageManagers(scoped));
  const scope = yield* usageScopeOf(scoped, asked, managers);
  const read = readWindow(asked, now);
  const catalog = yield* ModelCatalog;

  const totals = yield* hostedStoreOrUnavailable(
    workspaceTokenTotals(scoped, read.start, read.end, scope, read.zone.id),
  );

  const filtered =
    asked.provider === undefined
      ? totals
      : totals.filter(
          (row) => row.model !== null && providerOf(catalogIdOf(row.model)) === asked.provider,
        );

  const offered = yield* catalog.read;

  const earliest = yield* hostedStoreOrUnavailable(earliestWorkspaceAgent(scoped, scope.member));

  const current = monthIn(new Date(now), read.zone);

  return {
    month: read.month,
    from: read.from,
    to: read.to,
    months: offeredMonths(
      earliest === undefined ? current : monthIn(earliest, read.zone),
      current,
      read.month,
    ),
    generatedAt: now,
    days: tokenDays(filtered),
    sandboxDays: [],
    repositories: tokenRepositories(filtered),
    sources: tokenSources(filtered),
    agents: topTokenAgents(filtered),
    managers: tokenManagers(filtered, managers, offered, scope.includeAgents),
    rows: mergedTokenRows(filtered.map((row) => pricedTokenRow(row, offered))),
    plans: tokenPlans(filtered, offered),
  };
});

interface ActivityCounts {
  agentsStarted: number;
  pullRequestsMerged: number;
}

function countsUnder<Key>(totals: Map<Key, ActivityCounts>, key: Key): ActivityCounts {
  const held = totals.get(key) ?? { agentsStarted: 0, pullRequestsMerged: 0 };
  totals.set(key, held);

  return held;
}

const CALENDAR_DAYS = 371;

export const billingActivity = Effect.fn("web/billingActivity")(function* (
  db: MemberDatabase,
  workspaceId: string,
  asked: ActivityWindow,
): Effect.fn.Return<BillingActivityAnswer, HostedRefusal, DatabaseServices> {
  const scoped = yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.MEMBER);
  const now = yield* Clock.currentTimeMillis;
  const managers = yield* hostedStoreOrUnavailable(openableUsageManagers(scoped));
  const scope = yield* usageScopeOf(scoped, asked, managers);
  const read = readWindow(asked, now);

  const started = yield* hostedStoreOrUnavailable(
    workspaceAgentsStarted(scoped, read.start, read.end, scope),
  );

  const merged = yield* hostedStoreOrUnavailable(
    workspaceMergedPullRequests(scoped, read.start, read.end, scope),
  );

  const calendar = lastDays(dayIn(new Date(now), read.zone), CALENDAR_DAYS);

  const startedByDay = new Map(
    (yield* hostedStoreOrUnavailable(
      workspaceAgentsStartedByDay(
        scoped,
        dayStartIn(calendar.from, read.zone),
        dayStartIn(shiftedDay(calendar.to, 1), read.zone),
        scope,
        read.zone.id,
      ),
    )).map((row) => [row.day, row.agents]),
  );

  const byMember = new Map<string, ActivityCounts>();
  const byRepository = new Map<string | null, ActivityCounts>();
  const spelled = new Map<string, string>();

  const repositoryKey = (repository: string | null) => {
    if (repository === null) return null;
    const key = repository.toLowerCase();

    if (!spelled.has(key)) spelled.set(key, repository);

    return key;
  };

  for (const row of started) {
    const key = row.withheld ? PRIVATE_WORK : repositoryKey(row.repository);
    countsUnder(byMember, row.userId).agentsStarted += row.agents;
    countsUnder(byRepository, key).agentsStarted += row.agents;
  }

  const counted = new Map<string, Set<number>>();
  const countedOf = new Map<string, Map<string, Set<number>>>();

  for (const row of merged.toSorted((a, b) => Number(a.withheld) - Number(b.withheld))) {
    const key = row.repository.toLowerCase();
    const ofMember = countedOf.get(row.userId) ?? new Map<string, Set<number>>();
    const memberNumbers = ofMember.get(key) ?? new Set<number>();
    const numbers = counted.get(key) ?? new Set<number>();

    ofMember.set(key, memberNumbers);
    countedOf.set(row.userId, ofMember);
    counted.set(key, numbers);

    if (!memberNumbers.has(row.number)) {
      memberNumbers.add(row.number);
      countsUnder(byMember, row.userId).pullRequestsMerged += 1;
    }

    if (!numbers.has(row.number)) {
      numbers.add(row.number);
      countsUnder(
        byRepository,
        row.withheld ? PRIVATE_WORK : repositoryKey(row.repository),
      ).pullRequestsMerged += 1;
    }
  }

  return {
    month: read.month,
    from: read.from,
    to: read.to,
    generatedAt: now,
    calendar: rangeDays(calendar).map((day) => ({
      day,
      agentsStarted: startedByDay.get(day) ?? 0,
    })),
    agentsStarted: started.reduce((sum, row) => sum + row.agents, 0),
    pullRequestsMerged: [...counted.values()].reduce((sum, numbers) => sum + numbers.size, 0),
    members: [...byMember].map(([each, counts]) => ({ userId: each, ...counts })),
    repositories: [...byRepository].map(([key, counts]) => ({
      ...(key === PRIVATE_WORK
        ? PRIVATE_WORK_REPOSITORY
        : { repository: key === null ? null : (spelled.get(key) ?? key) }),
      ...counts,
    })),
  };
});

export const billingSession = Effect.fn("web/billingSession")(function* (
  db: MemberDatabase,
  workspaceId: string,
): Effect.fn.Return<BillingSessionAnswer, HostedRefusal, DatabaseServices> {
  yield* workspaceAs(db, workspaceId, WORKSPACE_ROLE.ADMIN);

  return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
});
