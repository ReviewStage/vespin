import {
  BILLING_TOKEN_SOURCE,
  type BillingActivityAnswer,
  type BillingTokensAnswer,
} from "@repo/features/billing-wire";
import {
  type DayRange,
  dayOf,
  rangeDays,
  rangeLength,
  rangeThrough,
  sameRange,
  steppedRange,
} from "@repo/features/day-range";
import { modelLabel } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { formatCompact, formatCount, formatPercent, formatUsd } from "@repo/features/number-format";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  GAP,
  Inline,
  SettingsBlock,
  SettingsSection,
  TrendBadge,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { AdminSection, STAT_LAYOUT, StatCards, type StatSpec } from "../admin/charts/stat-card.js";
import { billingActivityQuery, billingTokensQuery } from "../billing.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { DayStackChart, DayStackChartSkeleton } from "./usage-by-day.js";
import {
  formatEstimatedUsd,
  formatHours,
  formatHoursTick,
  formatSandboxHours,
  formatUsdTick,
  MICRO_USD_PER_USD,
  MINUTES_PER_HOUR,
  matchesProvider,
  SOURCE_LABEL,
  sumListPriceMicroUsd,
} from "./usage-format.js";
import { defaultUsageRange, UsageRangePicker, usageToday } from "./usage-range.js";

const DAILY_METRIC = {
  TOKENS: "tokens",
  API_VALUE: "api-value",
  SANDBOX_HOURS: "sandbox-hours",
} as const;

type DailyMetric = (typeof DAILY_METRIC)[keyof typeof DAILY_METRIC];

const DAILY_METRIC_LABEL = {
  [DAILY_METRIC.TOKENS]: "Tokens",
  [DAILY_METRIC.API_VALUE]: "Est. API value",
  [DAILY_METRIC.SANDBOX_HOURS]: "Sandbox hrs",
} as const satisfies Record<DailyMetric, string>;

const WORDS = {
  DAILY_METRIC: "Daily usage metric",
  UNKNOWN_MODEL: "Unknown model",
  OTHER_MODELS: "Other models",
  OTHER_SOURCES: "Other",
  NONE_IN_RANGE: "No tokens in these days.",
  NO_PRICED_IN_RANGE: "No API list-price estimates for these models.",
  NO_SANDBOX_IN_RANGE: "No cloud sandbox hours in these days.",
  SHOW_EVERYONE: "Show everyone",
  SHOW_ALL_PROVIDERS: "Show all providers",
  RESET_FILTERS: "Reset filters",
  TOKENS: "Tokens",
  API_VALUE: "Est. API value",
  API_VALUE_HINT: `Public API list rates · not billed by ${PRODUCT_NAME}`,
  ALL_PROVIDERS_SCOPE: "all providers",
  AGENTS_STARTED: "Coding agents started",
  PULL_REQUESTS_MERGED: "Pull requests merged",
  SANDBOX_HOURS: "Cloud sandbox hours",
  SANDBOX_HOURS_HINT: "Billed at cost in Settings › Billing",
  CACHE_HIT: "Cache hit rate",
  NO_PRIOR: "No usage before to compare",
  notCompared: (days: number) => `Couldn't compare with the ${days} days before`,
  UNREAD: "Couldn't load",
  TOKENS_READ_FAILED: "Couldn't load usage.",
  NO_INPUT: "No input tokens",
  UNKNOWN: "—",
  against: (days: number) => `vs ${days} days before`,
  cached: (cached: number, input: number) =>
    `${formatCompact(cached)} of ${formatCompact(input)} input tokens`,
} as const;

interface ActivityCounts {
  readonly agentsStarted: number;
  readonly pullRequestsMerged: number;
}

interface RangeFigures {
  readonly inputTokens: number;
  readonly tokens: number;
  readonly cachedInputTokens: number;
  readonly listPriceMicroUsd: number | null;
  readonly sandboxMinutes: number | undefined;
  readonly activity: ActivityCounts | undefined;
}

interface PriorFigures {
  readonly range: DayRange | undefined;
  readonly figures: RangeFigures | undefined;
  readonly settled: boolean;
}

interface Overview {
  readonly shown: RangeFigures;
  readonly prior: PriorFigures;
  readonly providerFiltered: boolean;
  readonly retryActivity: (() => void) | undefined;
}

function answerRange(answer: { from: string; to: string }): DayRange {
  return { from: answer.from, to: answer.to };
}

const NO_ACTIVITY: ActivityCounts = { agentsStarted: 0, pullRequestsMerged: 0 };

function activityOf(
  activity: BillingActivityAnswer | undefined,
  member: string | undefined,
): ActivityCounts | undefined {
  if (activity === undefined || member === undefined) return activity;

  return activity.members.find((each) => each.userId === member) ?? NO_ACTIVITY;
}

function figuresOf(
  tokens: BillingTokensAnswer,
  activity: BillingActivityAnswer | undefined,
  member: string | undefined,
  provider: ModelProvider | undefined,
): RangeFigures {
  const rows = tokens.rows.filter(
    (row) =>
      (member === undefined || row.userId === member) && matchesProvider(row.model, provider),
  );

  const sandboxDays =
    tokens.sandboxDays === undefined
      ? undefined
      : member === undefined
        ? tokens.sandboxDays
        : tokens.sandboxDays.filter((row) => row.userId === member);

  const sum = (pick: (row: BillingTokensAnswer["rows"][number]) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);

  return {
    inputTokens: sum((row) => row.inputTokens),
    tokens: sum((row) => row.inputTokens + row.outputTokens),
    cachedInputTokens: sum((row) => Math.min(row.cachedInputTokens, row.inputTokens)),
    listPriceMicroUsd: sumListPriceMicroUsd(rows),
    sandboxMinutes:
      sandboxDays === undefined
        ? undefined
        : sandboxDays.reduce((total, row) => total + row.billedMinutes, 0),
    activity: activityOf(activity, member),
  };
}

function scoped(words: string, scope: string | undefined): string {
  return scope === undefined ? words : `${words} · ${scope}`;
}

function TrendHint({
  recent,
  prior,
  move,
  range,
  scope,
}: {
  recent: number;
  prior: number;
  move?: string | undefined;
  range: DayRange;
  scope?: string | undefined;
}): React.JSX.Element {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-(--ui-space-8) gap-y-(--ui-space-4)">
      <TrendBadge recent={recent} prior={prior} text={move} />{" "}
      <span>{scoped(WORDS.against(rangeLength(range)), scope)}</span>
    </span>
  );
}

function againstPrior(
  overview: Overview,
  pick: (figures: RangeFigures) => number | undefined,
  scope?: string,
): ReactNode {
  const recent = pick(overview.shown);
  const { range, figures } = overview.prior;
  const prior = figures === undefined ? undefined : pick(figures);

  if (recent === undefined) return scoped(WORDS.UNREAD, scope);

  if (range === undefined) return scoped(WORDS.NO_PRIOR, scope);

  if (prior === undefined) return scoped(WORDS.notCompared(rangeLength(range)), scope);

  return <TrendHint recent={recent} prior={prior} range={range} scope={scope} />;
}

function apiValueHint(overview: Overview): ReactNode {
  const recent = overview.shown.listPriceMicroUsd;

  if (recent === null) return undefined;

  const { range, figures } = overview.prior;
  const prior = figures?.listPriceMicroUsd ?? undefined;

  if (range === undefined || prior === undefined) return undefined;

  if (recent === 0 && prior === 0) return undefined;

  const move = prior === 0 ? `+${formatUsd(recent / MICRO_USD_PER_USD)}` : undefined;

  return <TrendHint recent={recent} prior={prior} move={move} range={range} />;
}

function sandboxHoursHint(overview: Overview): ReactNode {
  const recent = overview.shown.sandboxMinutes;

  if (recent === undefined) return WORDS.UNREAD;

  const { range, figures } = overview.prior;
  const prior = figures?.sandboxMinutes;

  if (range === undefined || prior === undefined) return undefined;

  if (recent === 0 && prior === 0) return undefined;

  const move = prior === 0 ? `+${formatSandboxHours(recent)}` : undefined;

  return <TrendHint recent={recent} prior={prior} move={move} range={range} />;
}

function shownCount(value: number | undefined): string {
  return value === undefined ? WORDS.UNKNOWN : formatCount(value);
}

function activityHint(
  overview: Overview,
  pick: (figures: RangeFigures) => number | undefined,
): ReactNode {
  return againstPrior(
    overview,
    pick,
    overview.providerFiltered ? WORDS.ALL_PROVIDERS_SCOPE : undefined,
  );
}

function cacheHitRate({ cachedInputTokens, inputTokens }: RangeFigures): number | null {
  return inputTokens === 0 ? null : cachedInputTokens / inputTokens;
}

const OVERVIEW_STATS: readonly StatSpec<Overview>[] = [
  {
    key: "tokens",
    label: () => WORDS.TOKENS,
    value: (overview) => formatCompact(overview.shown.tokens),
    amount: (overview) => overview.shown.tokens,
    hint: (overview) => againstPrior(overview, (figures) => figures.tokens),
  },
  {
    key: "api-value",
    label: () => WORDS.API_VALUE,
    value: (overview) => formatEstimatedUsd(overview.shown.listPriceMicroUsd),
    amount: (overview) => overview.shown.listPriceMicroUsd,
    hint: apiValueHint,
    title: () => WORDS.API_VALUE_HINT,
  },
  {
    key: "cache",
    label: () => WORDS.CACHE_HIT,
    value: ({ shown }) => formatPercent(cacheHitRate(shown)),
    amount: ({ shown }) => cacheHitRate(shown),
    hint: ({ shown }) =>
      shown.inputTokens === 0
        ? WORDS.NO_INPUT
        : WORDS.cached(shown.cachedInputTokens, shown.inputTokens),
  },
  {
    key: "agents",
    label: () => WORDS.AGENTS_STARTED,
    value: (overview) => shownCount(overview.shown.activity?.agentsStarted),
    amount: (overview) => overview.shown.activity?.agentsStarted,
    hint: (overview) => activityHint(overview, (figures) => figures.activity?.agentsStarted),
    retry: (overview) => overview.retryActivity,
  },
  {
    key: "merged",
    label: () => WORDS.PULL_REQUESTS_MERGED,
    value: (overview) => shownCount(overview.shown.activity?.pullRequestsMerged),
    amount: (overview) => overview.shown.activity?.pullRequestsMerged,
    hint: (overview) => activityHint(overview, (figures) => figures.activity?.pullRequestsMerged),
    retry: (overview) => overview.retryActivity,
  },
  {
    key: "sandbox-hours",
    label: () => WORDS.SANDBOX_HOURS,
    value: (overview) => formatSandboxHours(overview.shown.sandboxMinutes),
    amount: (overview) => overview.shown.sandboxMinutes,
    hint: sandboxHoursHint,
    title: () => WORDS.SANDBOX_HOURS_HINT,
  },
];

function useLastSettled(overview: Overview | undefined): Overview | undefined {
  const last = useRef(overview);

  if (overview !== undefined) last.current = overview;

  return last.current;
}

function OverviewTiles({
  overview,
  action,
}: {
  overview: Overview | undefined;
  action: ReactNode;
}): React.JSX.Element {
  const shown = useLastSettled(overview);

  return (
    <AdminSection {...settingsSectionHead(SECTION.USAGE_OVERVIEW)} action={action}>
      <div
        className="transition-opacity aria-busy:opacity-disabled"
        aria-busy={overview === undefined && shown !== undefined}
      >
        <ReplayPrivate>
          <StatCards layout={STAT_LAYOUT.GRID} stats={OVERVIEW_STATS} data={shown} />
        </ReplayPrivate>
      </div>
    </AdminSection>
  );
}

function usePriorFigures(
  workspaceId: string,
  answer: BillingTokensAnswer | undefined,
  manages: boolean,
  member: string | undefined,
  provider: ModelProvider | undefined,
): PriorFigures {
  const range = answer === undefined ? undefined : steppedRange(answerRange(answer), -1);

  const offered =
    answer !== undefined &&
    range !== undefined &&
    answer.months.some((month) => month <= range.to.slice(0, 7));

  const queryRange = range ?? { from: "1970-01-01", to: "1970-01-01" };

  const tokens = useQuery({
    ...billingTokensQuery(workspaceId, queryRange, manages, member, provider),
    enabled: offered,
  });

  const activity = useQuery({
    ...billingActivityQuery(workspaceId, queryRange, manages, member),
    enabled: offered,
  });

  const tokensRead =
    range !== undefined && tokens.data !== undefined && sameRange(answerRange(tokens.data), range)
      ? tokens.data
      : undefined;

  const activityRead =
    range !== undefined &&
    activity.data !== undefined &&
    sameRange(answerRange(activity.data), range)
      ? activity.data
      : undefined;

  if (answer === undefined) return { range: undefined, figures: undefined, settled: false };

  if (!offered) return { range: undefined, figures: undefined, settled: true };

  const settled =
    (tokensRead !== undefined || tokens.isError) &&
    (activityRead !== undefined || activity.isError);

  return {
    range,
    figures:
      tokensRead === undefined ? undefined : figuresOf(tokensRead, activityRead, member, provider),
    settled,
  };
}

function modelName(model: string | null): string {
  return model === null ? WORDS.UNKNOWN_MODEL : modelLabel(model);
}

function sourceName(source: string | null): string {
  if (
    source === BILLING_TOKEN_SOURCE.INTERACTIVE ||
    source === BILLING_TOKEN_SOURCE.MANAGER ||
    source === BILLING_TOKEN_SOURCE.AUTOMATION
  ) {
    return SOURCE_LABEL[source];
  }

  return WORDS.OTHER_SOURCES;
}

function usdPerTokenByMemberModel(
  rows: BillingTokensAnswer["rows"],
): ReadonlyMap<string, ReadonlyMap<string | null, number>> {
  const byMember = new Map<string, Map<string | null, number>>();

  for (const row of rows) {
    if (row.listPriceMicroUsd === null) continue;
    const tokens = row.inputTokens + row.outputTokens;

    if (tokens <= 0) continue;

    const ofMember = byMember.get(row.userId) ?? new Map<string | null, number>();
    ofMember.set(row.model, row.listPriceMicroUsd / MICRO_USD_PER_USD / tokens);
    byMember.set(row.userId, ofMember);
  }

  return byMember;
}

function TokensByDay({
  answer,
  member,
  memberName,
  provider,
  providerName,
  onResetFilters,
}: {
  answer: BillingTokensAnswer | undefined;
  member: string | undefined;
  memberName: string | undefined;
  provider: ModelProvider | undefined;
  providerName: string | undefined;
  onResetFilters?: (() => void) | undefined;
}): React.JSX.Element {
  const [metric, setMetric] = useState<DailyMetric>(DAILY_METRIC.TOKENS);

  if (answer === undefined) return <TokensByDaySkeleton />;

  const offeredMetrics = Object.values(DAILY_METRIC).filter(
    (each) => each !== DAILY_METRIC.SANDBOX_HOURS || answer.sandboxDays !== undefined,
  );

  const activeMetric = offeredMetrics.includes(metric) ? metric : DAILY_METRIC.TOKENS;

  const days = answer.days.filter(
    (row) =>
      (member === undefined || row.userId === member) && matchesProvider(row.model, provider),
  );

  const rows = answer.rows.filter(
    (row) =>
      (member === undefined || row.userId === member) && matchesProvider(row.model, provider),
  );

  const sandboxDays =
    member === undefined
      ? (answer.sandboxDays ?? [])
      : (answer.sandboxDays ?? []).filter((row) => row.userId === member);

  const hasTokens = days.some((row) => row.tokens > 0);
  const hasSandbox = sandboxDays.some((row) => row.billedMinutes > 0);

  const rates =
    activeMetric === DAILY_METRIC.API_VALUE ? usdPerTokenByMemberModel(rows) : undefined;

  const entries =
    activeMetric === DAILY_METRIC.SANDBOX_HOURS
      ? sandboxDays.map((row) => ({
          day: row.day,
          key: row.source,
          value: row.billedMinutes / MINUTES_PER_HOUR,
        }))
      : rates === undefined
        ? days.map((row) => ({ day: row.day, key: row.model, value: row.tokens }))
        : days.flatMap((row) => {
            const rate = rates.get(row.userId)?.get(row.model);

            return rate === undefined
              ? []
              : [{ day: row.day, key: row.model, value: row.tokens * rate }];
          });

  const filtered = memberName !== undefined || providerName !== undefined;
  const isSandbox = activeMetric === DAILY_METRIC.SANDBOX_HOURS;

  const isFilteredEmpty = isSandbox
    ? memberName !== undefined && !hasSandbox
    : !hasTokens && filtered;

  const emptyWords: ReactNode = isFilteredEmpty ? (
    isSandbox ? (
      <>
        No cloud sandbox hours for <ReplayPrivate>{memberName}</ReplayPrivate> in these days.
      </>
    ) : memberName !== undefined && providerName !== undefined ? (
      <>
        No {providerName} usage for <ReplayPrivate>{memberName}</ReplayPrivate> in these days.
      </>
    ) : memberName !== undefined ? (
      <>
        No usage for <ReplayPrivate>{memberName}</ReplayPrivate> in these days.
      </>
    ) : (
      `No ${providerName} usage in these days.`
    )
  ) : isSandbox ? (
    WORDS.NO_SANDBOX_IN_RANGE
  ) : activeMetric === DAILY_METRIC.API_VALUE && hasTokens ? (
    WORDS.NO_PRICED_IN_RANGE
  ) : (
    WORDS.NONE_IN_RANGE
  );

  const resetLabel = isSandbox
    ? WORDS.SHOW_EVERYONE
    : memberName !== undefined && providerName !== undefined
      ? WORDS.RESET_FILTERS
      : memberName !== undefined
        ? WORDS.SHOW_EVERYONE
        : WORDS.SHOW_ALL_PROVIDERS;

  const emptyAction =
    isFilteredEmpty && onResetFilters !== undefined ? (
      <Button variant={BUTTON_VARIANT.SUBTLE} size={BUTTON_SIZE.COMPACT} onClick={onResetFilters}>
        {resetLabel}
      </Button>
    ) : undefined;

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_DAILY)}
      action={
        <ChoiceBar
          label={WORDS.DAILY_METRIC}
          items={offeredMetrics.map((each) => ({
            value: each,
            label: DAILY_METRIC_LABEL[each],
          }))}
          value={activeMetric}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          size={CHOICE_BAR_SIZE.COMPACT}
          onChange={setMetric}
        />
      }
    >
      <SettingsBlock>
        <DayStackChart
          days={rangeDays(rangeThrough(answerRange(answer), dayOf(new Date(answer.generatedAt))))}
          generatedAt={answer.generatedAt}
          entries={entries}
          nameOf={activeMetric === DAILY_METRIC.SANDBOX_HOURS ? sourceName : modelName}
          restLabel={
            activeMetric === DAILY_METRIC.SANDBOX_HOURS ? WORDS.OTHER_SOURCES : WORDS.OTHER_MODELS
          }
          emptyWords={emptyWords}
          emptyAction={emptyAction}
          tick={
            activeMetric === DAILY_METRIC.SANDBOX_HOURS
              ? formatHoursTick
              : activeMetric === DAILY_METRIC.API_VALUE
                ? formatUsdTick
                : formatCompact
          }
          valueFormatter={
            activeMetric === DAILY_METRIC.SANDBOX_HOURS
              ? formatHours
              : activeMetric === DAILY_METRIC.API_VALUE
                ? (value) => formatEstimatedUsd(value * MICRO_USD_PER_USD)
                : formatCount
          }
        />
      </SettingsBlock>
    </SettingsSection>
  );
}

function TokensByDaySkeleton(): React.JSX.Element {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.USAGE_DAILY)}>
      <SettingsBlock>
        <DayStackChartSkeleton />
      </SettingsBlock>
    </SettingsSection>
  );
}

function useOverview(
  workspaceId: string,
  range: DayRange,
  answer: BillingTokensAnswer | undefined,
  manages: boolean,
  member: string | undefined,
  provider: ModelProvider | undefined,
): Overview | undefined {
  const read = answer === undefined ? undefined : answerRange(answer);
  const activity = useQuery(billingActivityQuery(workspaceId, range, manages, member));
  const prior = usePriorFigures(workspaceId, answer, manages, member, provider);

  const activityRead =
    read !== undefined && activity.data !== undefined && sameRange(answerRange(activity.data), read)
      ? activity.data
      : undefined;

  const activitySettled = activityRead !== undefined || activity.isError;

  return answer !== undefined && activitySettled && prior.settled
    ? {
        shown: figuresOf(answer, activityRead, member, provider),
        prior,
        providerFiltered: provider !== undefined,
        retryActivity: activityRead === undefined ? () => void activity.refetch() : undefined,
      }
    : undefined;
}

function MemberTiles({
  workspaceId,
  range,
  answer,
  manages,
  userId,
}: {
  workspaceId: string;
  range: DayRange;
  answer: BillingTokensAnswer;
  manages: boolean;
  userId: string;
}): React.JSX.Element {
  const overview = useOverview(workspaceId, range, answer, manages, userId, undefined);

  return (
    <ReplayPrivate>
      <StatCards layout={STAT_LAYOUT.GRID} stats={OVERVIEW_STATS} data={overview} />
    </ReplayPrivate>
  );
}

function OverviewControls({
  range,
  today,
  filter,
  onRange,
}: {
  range: DayRange;
  today: string;
  filter?: ReactNode;
  onRange: (range: DayRange) => void;
}): React.JSX.Element {
  const dates = <UsageRangePicker range={range} today={today} onRange={onRange} />;

  return filter === undefined ? (
    dates
  ) : (
    <Inline gap={GAP.CONTROL}>
      {filter}
      {dates}
    </Inline>
  );
}

export function UsageOverview({
  workspaceId,
  range,
  today,
  answer,
  manages,
  member,
  memberName,
  provider,
  providerName,
  filter,
  onRange,
  onResetFilters,
}: {
  workspaceId: string;
  range: DayRange;
  today: string;
  answer: BillingTokensAnswer | undefined;
  manages: boolean;
  member?: string | undefined;
  memberName?: string | undefined;
  provider?: ModelProvider | undefined;
  providerName?: string | undefined;
  filter?: ReactNode;
  onRange: (range: DayRange) => void;
  onResetFilters?: (() => void) | undefined;
}): React.JSX.Element {
  const overview = useOverview(workspaceId, range, answer, manages, member, provider);

  return (
    <>
      <OverviewTiles
        overview={overview}
        action={<OverviewControls range={range} today={today} filter={filter} onRange={onRange} />}
      />
      <TokensByDay
        answer={answer}
        member={member}
        memberName={memberName}
        provider={provider}
        providerName={providerName}
        onResetFilters={onResetFilters}
      />
    </>
  );
}

export function MemberUsage({
  workspaceId,
  userId,
  manages,
}: {
  workspaceId: string;
  userId: string;
  manages: boolean;
}): React.JSX.Element {
  const [range] = useState(() => defaultUsageRange(usageToday()));
  const tokens = useQuery(billingTokensQuery(workspaceId, range, manages, userId));

  if (tokens.data !== undefined) {
    return (
      <MemberTiles
        workspaceId={workspaceId}
        range={range}
        answer={tokens.data}
        manages={manages}
        userId={userId}
      />
    );
  }

  if (tokens.isError) {
    return (
      <ReadFailed
        line={WORDS.TOKENS_READ_FAILED}
        surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
        error={tokens.error}
        onRetry={() => void tokens.refetch()}
      />
    );
  }

  return <StatCards layout={STAT_LAYOUT.GRID} stats={OVERVIEW_STATS} data={undefined} />;
}
