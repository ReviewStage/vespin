import type { BillingActivityAnswer, BillingTokensAnswer } from "@repo/features/billing-wire";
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
import { formatCompact, formatCount, formatPercent } from "@repo/features/number-format";
import { formatDayRange } from "@repo/features/time-format";
import { SettingsBlock, SettingsSection } from "@repo/ui";
import { formatTrendMove } from "@repo/ui/admin-format";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { AdminSection, STAT_LAYOUT, StatCards, type StatSpec } from "../admin/charts/stat-card.js";
import { billingActivityQuery, billingTokensQuery } from "../billing.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { DayStackChart, DayStackChartSkeleton } from "./usage-by-day.js";
import { UsageRangePicker } from "./usage-range.js";

const WORDS = {
  caption: (range: DayRange) =>
    `${formatDayRange(range.from, range.to)}, in UTC, for every section below. Activity always shows the trailing year.`,
  UNKNOWN_MODEL: "Unknown model",
  OTHER_MODELS: "Other models",
  NONE_IN_RANGE: "No tokens in these days.",
  TOKENS: "Tokens",
  AGENTS_STARTED: "Coding agents started",
  PULL_REQUESTS_MERGED: "Pull requests merged",
  CACHE_HIT: "Cache hit rate",
  NO_PRIOR: "No usage before to compare",
  notCompared: (days: number) => `Couldn't compare with the ${days} days before`,
  UNREAD: "Couldn't be read",
  NO_INPUT: "No input tokens",
  UNKNOWN: "—",
  against: (move: string, days: number) => `${move} against the ${days} days before`,
  cached: (cached: number, input: number) =>
    `${formatCompact(cached)} of ${formatCompact(input)} input tokens`,
} as const;

interface RangeFigures {
  readonly inputTokens: number;
  readonly tokens: number;
  readonly cachedInputTokens: number;
  readonly activity: BillingActivityAnswer | undefined;
}

interface PriorFigures {
  readonly range: DayRange | undefined;
  readonly figures: RangeFigures | undefined;
  readonly settled: boolean;
}

interface Overview {
  readonly shown: RangeFigures;
  readonly prior: PriorFigures;
}

function answerRange(answer: { from: string; to: string }): DayRange {
  return { from: answer.from, to: answer.to };
}

function figuresOf(
  tokens: BillingTokensAnswer,
  activity: BillingActivityAnswer | undefined,
): RangeFigures {
  const sum = (pick: (row: BillingTokensAnswer["rows"][number]) => number) =>
    tokens.rows.reduce((total, row) => total + pick(row), 0);

  return {
    inputTokens: sum((row) => row.inputTokens),
    tokens: sum((row) => row.inputTokens + row.outputTokens),
    cachedInputTokens: sum((row) => Math.min(row.cachedInputTokens, row.inputTokens)),
    activity,
  };
}

function againstPrior(
  overview: Overview,
  pick: (figures: RangeFigures) => number | undefined,
): string {
  const recent = pick(overview.shown);
  const { range, figures } = overview.prior;
  const prior = figures === undefined ? undefined : pick(figures);

  if (recent === undefined) return WORDS.UNREAD;

  if (range === undefined) return WORDS.NO_PRIOR;

  if (prior === undefined) return WORDS.notCompared(rangeLength(range));

  return WORDS.against(formatTrendMove({ recent, prior }), rangeLength(range));
}

function shownCount(value: number | undefined): string {
  return value === undefined ? WORDS.UNKNOWN : formatCount(value);
}

const OVERVIEW_STATS: readonly StatSpec<Overview>[] = [
  {
    key: "tokens",
    label: () => WORDS.TOKENS,
    value: (overview) => formatCompact(overview.shown.tokens),
    hint: (overview) => againstPrior(overview, (figures) => figures.tokens),
  },
  {
    key: "agents",
    label: () => WORDS.AGENTS_STARTED,
    value: (overview) => shownCount(overview.shown.activity?.agentsStarted),
    hint: (overview) => againstPrior(overview, (figures) => figures.activity?.agentsStarted),
  },
  {
    key: "merged",
    label: () => WORDS.PULL_REQUESTS_MERGED,
    value: (overview) => shownCount(overview.shown.activity?.pullRequestsMerged),
    hint: (overview) => againstPrior(overview, (figures) => figures.activity?.pullRequestsMerged),
  },
  {
    key: "cache",
    label: () => WORDS.CACHE_HIT,
    value: ({ shown }) =>
      formatPercent(shown.inputTokens === 0 ? null : shown.cachedInputTokens / shown.inputTokens),
    hint: ({ shown }) =>
      shown.inputTokens === 0
        ? WORDS.NO_INPUT
        : WORDS.cached(shown.cachedInputTokens, shown.inputTokens),
  },
];

function OverviewTiles({
  overview,
  caption,
  action,
}: {
  overview: Overview | undefined;
  caption: string;
  action: React.ReactNode;
}): React.JSX.Element {
  return (
    <AdminSection
      {...settingsSectionHead(SECTION.USAGE_OVERVIEW)}
      caption={caption}
      action={action}
    >
      <ReplayMask>
        <StatCards layout={STAT_LAYOUT.PAIRS} stats={OVERVIEW_STATS} data={overview} />
      </ReplayMask>
    </AdminSection>
  );
}

function usePriorFigures(
  workspaceId: string,
  answer: BillingTokensAnswer,
  manages: boolean,
): PriorFigures {
  const range = steppedRange(answerRange(answer), -1);
  const offered = answer.months.some((month) => month <= range.to.slice(0, 7));
  const tokens = useQuery({ ...billingTokensQuery(workspaceId, range, manages), enabled: offered });

  const activity = useQuery({
    ...billingActivityQuery(workspaceId, range, manages),
    enabled: offered,
  });

  const tokensRead =
    tokens.data !== undefined && sameRange(answerRange(tokens.data), range)
      ? tokens.data
      : undefined;

  const activityRead =
    activity.data !== undefined && sameRange(answerRange(activity.data), range)
      ? activity.data
      : undefined;

  if (!offered) return { range: undefined, figures: undefined, settled: true };

  const settled =
    (tokensRead !== undefined || tokens.isError) &&
    (activityRead !== undefined || activity.isError);

  return {
    range,
    figures: tokensRead === undefined ? undefined : figuresOf(tokensRead, activityRead),
    settled,
  };
}

function modelName(model: string | null): string {
  return model === null ? WORDS.UNKNOWN_MODEL : modelLabel(model);
}

function TokensByDay({ answer }: { answer: BillingTokensAnswer }): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsBlock>
        <DayStackChart
          days={rangeDays(rangeThrough(answerRange(answer), dayOf(new Date(answer.generatedAt))))}
          generatedAt={answer.generatedAt}
          entries={answer.days.map((row) => ({ day: row.day, key: row.model, value: row.tokens }))}
          nameOf={modelName}
          restLabel={WORDS.OTHER_MODELS}
          emptyWords={WORDS.NONE_IN_RANGE}
          tick={formatCompact}
          valueFormatter={formatCount}
        />
      </SettingsBlock>
    </SettingsSection>
  );
}

function TokensByDaySkeleton(): React.JSX.Element {
  return (
    <SettingsSection>
      <SettingsBlock>
        <DayStackChartSkeleton />
      </SettingsBlock>
    </SettingsSection>
  );
}

export function UsageOverview({
  workspaceId,
  range,
  today,
  answer,
  manages,
  onRange,
}: {
  workspaceId: string;
  range: DayRange;
  today: string;
  answer: BillingTokensAnswer;
  manages: boolean;
  onRange: (range: DayRange) => void;
}): React.JSX.Element {
  const read = answerRange(answer);
  const activity = useQuery(billingActivityQuery(workspaceId, range, manages));
  const prior = usePriorFigures(workspaceId, answer, manages);

  const activityRead =
    activity.data !== undefined && sameRange(answerRange(activity.data), read)
      ? activity.data
      : undefined;

  const activitySettled = activityRead !== undefined || activity.isError;

  const overview =
    activitySettled && prior.settled
      ? { shown: figuresOf(answer, activityRead), prior }
      : undefined;

  return (
    <>
      <OverviewTiles
        overview={overview}
        caption={WORDS.caption(read)}
        action={<UsageRangePicker range={range} today={today} onRange={onRange} />}
      />
      <TokensByDay answer={answer} />
    </>
  );
}

export function UsageOverviewSkeleton({
  range,
  today,
  onRange,
}: {
  range: DayRange;
  today: string;
  onRange: (range: DayRange) => void;
}): React.JSX.Element {
  return (
    <>
      <OverviewTiles
        overview={undefined}
        caption={WORDS.caption(range)}
        action={<UsageRangePicker range={range} today={today} onRange={onRange} />}
      />
      <TokensByDaySkeleton />
    </>
  );
}
