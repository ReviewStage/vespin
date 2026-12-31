import {
  BILLING_TOKEN_SOURCE,
  type BillingActivityAnswer,
  type BillingTokensAnswer,
} from "@repo/features/billing-wire";
import {
  type DayRange,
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
  SettingsBlock,
  SettingsSection,
  Skeleton,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TrendBadge,
  usePhoneSettingsRows,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import { AdminSection, STAT_LAYOUT, StatCards, type StatSpec } from "../admin/charts/stat-card.js";
import { billingActivityQuery, billingTokensQuery } from "../billing.js";
import { ChoiceRow } from "./choice-row.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { DayStackChart, DayStackChartSkeleton } from "./usage-by-day.js";
import { NoFilteredUsage, resetFiltersLabel, usageFiltered } from "./usage-filters.js";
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
import { defaultUsageRange, usageDay, usageToday } from "./usage-range.js";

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
  METRIC: "Metric",
  UNKNOWN_MODEL: "Unknown model",
  OTHER_MODELS: "Other models",
  OTHER_SOURCES: "Other",
  NONE_IN_RANGE: "No tokens in these days.",
  NO_PRICED_IN_RANGE: "No API list-price estimates for these models.",
  NO_SANDBOX_IN_RANGE: "No cloud sandbox hours in these days.",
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
  INPUT: "Input",
  CACHED_INPUT: "Cached input",
  OUTPUT: "Output",
  AGENTS: "Agents",
  WITH_MANAGER: "With the manager",
  ofInput: (share: string) => `${share} of input`,
  unpriced: (tokens: number) => `${formatCompact(tokens)} unpriced`,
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

const SANDBOX_STAT: StatSpec<Overview> = {
  key: "sandbox-hours",
  label: () => WORDS.SANDBOX_HOURS,
  value: (overview) => formatSandboxHours(overview.shown.sandboxMinutes),
  amount: (overview) => overview.shown.sandboxMinutes,
  hint: sandboxHoursHint,
  title: () => WORDS.SANDBOX_HOURS_HINT,
};

const MANAGER_STATS: readonly StatSpec<Overview>[] = [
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
];

const OVERVIEW_STATS: readonly StatSpec<Overview>[] = [...MANAGER_STATS, SANDBOX_STAT];

function useLastSettled(overview: Overview | undefined): Overview | undefined {
  const last = useRef(overview);

  if (overview !== undefined) last.current = overview;

  return last.current;
}

function OverviewTiles({
  overview,
  stats,
}: {
  overview: Overview | undefined;
  stats: readonly StatSpec<Overview>[];
}): React.JSX.Element {
  const shown = useLastSettled(overview);

  return (
    <AdminSection {...settingsSectionHead(SECTION.USAGE_OVERVIEW)}>
      <div
        className="transition-opacity aria-busy:opacity-disabled"
        aria-busy={overview === undefined && shown !== undefined}
      >
        <ReplayPrivate>
          <StatCards layout={STAT_LAYOUT.GRID} stats={stats} data={shown} />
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
  manager: string | undefined,
): PriorFigures {
  const range = answer === undefined ? undefined : steppedRange(answerRange(answer), -1);

  const offered =
    answer !== undefined &&
    range !== undefined &&
    answer.months.some((month) => month <= range.to.slice(0, 7));

  const queryRange = range ?? { from: "1970-01-01", to: "1970-01-01" };

  const tokens = useQuery({
    ...billingTokensQuery(workspaceId, queryRange, manages, member, provider, manager),
    enabled: offered,
  });

  const activity = useQuery({
    ...billingActivityQuery(workspaceId, queryRange, manages, member, manager),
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
  managerName,
  onResetFilters,
}: {
  answer: BillingTokensAnswer | undefined;
  member: string | undefined;
  memberName: string | undefined;
  provider: ModelProvider | undefined;
  providerName: string | undefined;
  managerName: string | undefined;
  onResetFilters?: (() => void) | undefined;
}): React.JSX.Element {
  const phone = usePhoneSettingsRows();
  const [metric, setMetric] = useState<DailyMetric>(DAILY_METRIC.TOKENS);

  if (answer === undefined) return <TokensByDaySkeleton />;

  const offeredMetrics = Object.values(DAILY_METRIC).filter(
    (each) =>
      each !== DAILY_METRIC.SANDBOX_HOURS ||
      (answer.sandboxDays !== undefined && managerName === undefined),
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

  const names = { memberName, managerName, providerName };
  const isSandbox = activeMetric === DAILY_METRIC.SANDBOX_HOURS;

  const isFilteredEmpty = isSandbox
    ? memberName !== undefined && !hasSandbox
    : !hasTokens && usageFiltered(names);

  const emptyWords: ReactNode = isFilteredEmpty ? (
    isSandbox ? (
      <>
        No cloud sandbox hours for <ReplayPrivate>{memberName}</ReplayPrivate> in these days.
      </>
    ) : (
      <>
        <NoFilteredUsage {...names} />.
      </>
    )
  ) : isSandbox ? (
    WORDS.NO_SANDBOX_IN_RANGE
  ) : activeMetric === DAILY_METRIC.API_VALUE && hasTokens ? (
    WORDS.NO_PRICED_IN_RANGE
  ) : (
    WORDS.NONE_IN_RANGE
  );

  const emptyAction =
    isFilteredEmpty && onResetFilters !== undefined ? (
      <Button variant={BUTTON_VARIANT.SUBTLE} size={BUTTON_SIZE.COMPACT} onClick={onResetFilters}>
        {resetFiltersLabel(isSandbox ? { memberName } : names)}
      </Button>
    ) : undefined;

  const metrics = offeredMetrics.map((each) => ({
    value: each,
    label: DAILY_METRIC_LABEL[each],
  }));

  const today = usageDay(answer.generatedAt);

  return (
    <SettingsSection
      {...settingsSectionHead(SECTION.USAGE_DAILY)}
      action={
        phone ? undefined : (
          <ChoiceBar
            label={WORDS.DAILY_METRIC}
            items={metrics}
            value={activeMetric}
            look={CHOICE_BAR_LOOK.SEGMENTED}
            size={CHOICE_BAR_SIZE.COMPACT}
            onChange={setMetric}
          />
        )
      }
    >
      {phone ? (
        <ChoiceRow label={WORDS.METRIC} items={metrics} value={activeMetric} onChange={setMetric} />
      ) : null}
      <SettingsBlock>
        <DayStackChart
          days={rangeDays(rangeThrough(answerRange(answer), today))}
          generatedAt={answer.generatedAt}
          today={today}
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
  manager: string | undefined,
): Overview | undefined {
  const read = answer === undefined ? undefined : answerRange(answer);
  const activity = useQuery(billingActivityQuery(workspaceId, range, manages, member, manager));
  const prior = usePriorFigures(workspaceId, answer, manages, member, provider, manager);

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
  const overview = useOverview(workspaceId, range, answer, manages, userId, undefined, undefined);

  return (
    <ReplayPrivate>
      <StatCards layout={STAT_LAYOUT.GRID} stats={OVERVIEW_STATS} data={overview} />
    </ReplayPrivate>
  );
}

export function UsageOverview({
  workspaceId,
  range,
  answer,
  manages,
  member,
  memberName,
  provider,
  providerName,
  manager,
  managerName,
  onResetFilters,
}: {
  workspaceId: string;
  range: DayRange;
  answer: BillingTokensAnswer | undefined;
  manages: boolean;
  member?: string | undefined;
  memberName?: string | undefined;
  provider?: ModelProvider | undefined;
  providerName?: string | undefined;
  manager?: string | undefined;
  managerName?: string | undefined;
  onResetFilters?: (() => void) | undefined;
}): React.JSX.Element {
  const overview = useOverview(workspaceId, range, answer, manages, member, provider, manager);

  return (
    <>
      <OverviewTiles
        overview={overview}
        stats={manager === undefined ? OVERVIEW_STATS : MANAGER_STATS}
      />
      <TokensByDay
        answer={answer}
        member={member}
        memberName={memberName}
        provider={provider}
        providerName={providerName}
        managerName={managerName}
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

const FIGURE_SKELETON_WIDTH = "64px";

type ManagerRow = NonNullable<BillingTokensAnswer["managers"]>[number];

type ManagerCounts = Omit<ManagerRow, "agentId" | "title" | "privateWork" | "userId">;

interface ManagerFigure {
  readonly label: string;
  readonly title?: string;
  readonly value: (row: ManagerCounts) => string;
  readonly hint?: (row: ManagerCounts, manages: boolean) => string | undefined;
}

const MANAGER_FIGURES: readonly ManagerFigure[] = [
  {
    label: WORDS.API_VALUE,
    title: WORDS.API_VALUE_HINT,
    value: (row) => formatEstimatedUsd(row.listPriceMicroUsd),
    hint: (row) =>
      row.listPriceMicroUsd === null || row.unpricedTokens === 0
        ? undefined
        : WORDS.unpriced(row.unpricedTokens),
  },
  { label: WORDS.TOKENS, value: (row) => formatCompact(row.inputTokens + row.outputTokens) },
  { label: WORDS.INPUT, value: (row) => formatCompact(row.inputTokens) },
  {
    label: WORDS.CACHED_INPUT,
    value: (row) => formatCompact(row.cachedInputTokens),
    hint: (row) =>
      row.inputTokens === 0
        ? undefined
        : WORDS.ofInput(formatPercent(row.cachedInputTokens / row.inputTokens)),
  },
  { label: WORDS.OUTPUT, value: (row) => formatCompact(row.outputTokens) },
  {
    label: WORDS.AGENTS,
    value: (row) => formatCount(row.agents),
    hint: (row, manages) => (manages && row.agents > 0 ? WORDS.WITH_MANAGER : undefined),
  },
];

const NO_MANAGER_COUNTS: ManagerCounts = {
  agents: 0,
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  unpricedTokens: 0,
  listPriceMicroUsd: 0,
};

function ManagerFigures({
  figureOf,
  hintOf,
}: {
  figureOf: (figure: ManagerFigure) => ReactNode;
  hintOf?: (figure: ManagerFigure) => string | undefined;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(112px,1fr))] gap-(--ui-space-16) px-(--ui-space-8) pt-(--ui-space-8)">
      {MANAGER_FIGURES.map((figure) => {
        const hint = hintOf?.(figure);

        return (
          <div key={figure.label} title={figure.title}>
            <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {figure.label}
            </Text>
            <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.TITLE} className="tabular-nums">
              {figureOf(figure)}
            </Text>
            {hint === undefined ? null : (
              <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                <ReplayPrivate>{hint}</ReplayPrivate>
              </Text>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ManagerFiguresSkeleton(): React.JSX.Element {
  return <ManagerFigures figureOf={() => <Skeleton width={FIGURE_SKELETON_WIDTH} />} />;
}

export function ManagerUsage({
  workspaceId,
  managerAgentId,
  manages,
}: {
  workspaceId: string;
  managerAgentId: string;
  manages: boolean;
}): React.JSX.Element {
  const [range] = useState(() => defaultUsageRange(usageToday()));

  const tokens = useQuery(
    billingTokensQuery(workspaceId, range, manages, undefined, undefined, managerAgentId),
  );

  if (tokens.data === undefined && tokens.isError) {
    return (
      <ReadFailed
        line={WORDS.TOKENS_READ_FAILED}
        surface={FAILURE_SURFACE.WORKSPACE_BILLING_READ}
        error={tokens.error}
        onRetry={() => void tokens.refetch()}
      />
    );
  }

  if (tokens.data === undefined) return <ManagerFiguresSkeleton />;

  const row =
    tokens.data.managers?.find((each) => each.agentId === managerAgentId) ?? NO_MANAGER_COUNTS;

  return (
    <ManagerFigures
      figureOf={({ value }) => <ReplayPrivate>{value(row)}</ReplayPrivate>}
      hintOf={({ hint }) => hint?.(row, manages)}
    />
  );
}
