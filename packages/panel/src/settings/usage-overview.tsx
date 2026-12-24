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
  CHANGE_TONE,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChangeSummary,
  ChangeSummarySkeleton,
  type ChangeTone,
  ChoiceBar,
  GAP,
  Inline,
  type MetricChange,
  type MetricDelta,
  SETTINGS_SECTION_FRAME,
  SettingsBlock,
  SettingsSection,
} from "@repo/ui";
import {
  formatTrendMove,
  TREND_DIRECTION,
  type TrendDirection,
  trendDirection,
} from "@repo/ui/admin-format";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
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
  ALL_PROVIDERS_SCOPE: "All providers",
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
  against: (days: number) => `Against the ${days} days before`,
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

interface OverviewMetric {
  readonly key: string;
  readonly label: string;
  readonly title?: string | undefined;
  readonly noted: boolean;
  readonly rise: ChangeTone;
  readonly ofActivity: boolean;
  readonly pick: (figures: RangeFigures) => number | null | undefined;
  readonly format: (amount: number | null) => string;
  readonly formatMove: (recent: number, prior: number) => string;
  readonly note?: ((shown: RangeFigures) => string) | undefined;
}

function relativeMove(formatAmount: (amount: number) => string) {
  return (recent: number, prior: number): string =>
    prior === 0 && recent > 0 ? `+${formatAmount(recent)}` : formatTrendMove({ recent, prior });
}

function pointsMove(recent: number, prior: number): string {
  const points = recent - prior;

  if (points === 0) return formatTrendMove({ recent, prior });
  const size = Math.abs(points);

  return `${points > 0 ? "+" : "−"}${size} ${size === 1 ? "pt" : "pts"}`;
}

function cacheHitPercent({ cachedInputTokens, inputTokens }: RangeFigures): number | null {
  return inputTokens === 0 ? null : Math.round((cachedInputTokens / inputTokens) * 100);
}

function shownCount(amount: number | null): string {
  return amount === null ? WORDS.UNKNOWN : formatCount(amount);
}

const OVERVIEW_METRICS: readonly OverviewMetric[] = [
  {
    key: "tokens",
    label: WORDS.TOKENS,
    noted: false,
    rise: CHANGE_TONE.NEUTRAL,
    ofActivity: false,
    pick: (figures) => figures.tokens,
    format: (amount) => (amount === null ? WORDS.UNKNOWN : formatCompact(amount)),
    formatMove: relativeMove(formatCompact),
  },
  {
    key: "api-value",
    label: WORDS.API_VALUE,
    title: WORDS.API_VALUE_HINT,
    noted: false,
    rise: CHANGE_TONE.NEUTRAL,
    ofActivity: false,
    pick: (figures) => figures.listPriceMicroUsd,
    format: formatEstimatedUsd,
    formatMove: relativeMove((microUsd) => formatUsd(microUsd / MICRO_USD_PER_USD)),
  },
  {
    key: "cache",
    label: WORDS.CACHE_HIT,
    noted: true,
    rise: CHANGE_TONE.POSITIVE,
    ofActivity: false,
    pick: cacheHitPercent,
    format: (amount) => formatPercent(amount === null ? null : amount / 100),
    formatMove: pointsMove,
    note: (shown) =>
      shown.inputTokens === 0
        ? WORDS.NO_INPUT
        : WORDS.cached(shown.cachedInputTokens, shown.inputTokens),
  },
  {
    key: "agents",
    label: WORDS.AGENTS_STARTED,
    noted: false,
    rise: CHANGE_TONE.NEUTRAL,
    ofActivity: true,
    pick: (figures) => figures.activity?.agentsStarted,
    format: shownCount,
    formatMove: relativeMove(formatCount),
  },
  {
    key: "merged",
    label: WORDS.PULL_REQUESTS_MERGED,
    noted: false,
    rise: CHANGE_TONE.POSITIVE,
    ofActivity: true,
    pick: (figures) => figures.activity?.pullRequestsMerged,
    format: shownCount,
    formatMove: relativeMove(formatCount),
  },
  {
    key: "sandbox-hours",
    label: WORDS.SANDBOX_HOURS,
    title: WORDS.SANDBOX_HOURS_HINT,
    noted: false,
    rise: CHANGE_TONE.NEUTRAL,
    ofActivity: false,
    pick: (figures) => figures.sandboxMinutes,
    format: (amount) => formatSandboxHours(amount ?? undefined),
    formatMove: relativeMove(formatSandboxHours),
  },
];

function deltaTone(rise: ChangeTone, direction: TrendDirection): ChangeTone {
  if (rise === CHANGE_TONE.NEUTRAL || direction === TREND_DIRECTION.FLAT) {
    return CHANGE_TONE.NEUTRAL;
  }

  return direction === TREND_DIRECTION.UP ? CHANGE_TONE.POSITIVE : CHANGE_TONE.NEGATIVE;
}

function metricDelta(metric: OverviewMetric, recent: number, prior: number): MetricDelta {
  const direction = trendDirection({ recent, prior });

  return {
    words: metric.formatMove(recent, prior),
    direction,
    tone: deltaTone(metric.rise, direction),
  };
}

function metricChange(metric: OverviewMetric, overview: Overview): MetricChange {
  const { key, label, title, pick, format } = metric;
  const { shown, prior: before, providerFiltered, retryActivity } = overview;
  const recent = pick(shown);
  const prior = before.figures === undefined ? undefined : pick(before.figures);

  const notes = [
    recent === undefined ? WORDS.UNREAD : metric.note?.(shown),
    recent !== undefined &&
    prior === undefined &&
    before.range !== undefined &&
    before.figures !== undefined
      ? WORDS.notCompared(rangeLength(before.range))
      : undefined,
    metric.ofActivity && providerFiltered ? WORDS.ALL_PROVIDERS_SCOPE : undefined,
  ].filter((note) => note !== undefined);

  return {
    key,
    label,
    title,
    value: format(recent ?? null),
    prior: recent === undefined || prior === undefined ? undefined : format(prior),
    delta:
      recent === undefined || recent === null || prior === undefined || prior === null
        ? undefined
        : metricDelta(metric, recent, prior),
    note: notes.length === 0 ? undefined : notes.join(" · "),
    onRetry: metric.ofActivity ? retryActivity : undefined,
  };
}

function comparisonWords({ range, figures }: PriorFigures): string {
  if (range === undefined) return WORDS.NO_PRIOR;

  return figures === undefined
    ? WORDS.notCompared(rangeLength(range))
    : WORDS.against(rangeLength(range));
}

function OverviewSummary({
  range,
  overview,
}: {
  range: DayRange;
  overview: Overview | undefined;
}): React.JSX.Element {
  if (overview === undefined) {
    return (
      <ChangeSummarySkeleton
        comparison={WORDS.against(rangeLength(range))}
        metrics={OVERVIEW_METRICS}
      />
    );
  }

  return (
    <ReplayPrivate>
      <ChangeSummary
        comparison={comparisonWords(overview.prior)}
        changes={OVERVIEW_METRICS.map((metric) => metricChange(metric, overview))}
      />
    </ReplayPrivate>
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

function MemberSummary({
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

  return <OverviewSummary range={range} overview={overview} />;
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
      <SettingsSection
        {...settingsSectionHead(SECTION.USAGE_OVERVIEW)}
        action={<OverviewControls range={range} today={today} filter={filter} onRange={onRange} />}
        frame={SETTINGS_SECTION_FRAME.NONE}
      >
        <OverviewSummary range={range} overview={overview} />
      </SettingsSection>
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
      <MemberSummary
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

  return <OverviewSummary range={range} overview={undefined} />;
}
