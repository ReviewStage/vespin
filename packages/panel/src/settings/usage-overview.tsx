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
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { formatDayRange } from "@repo/features/time-format";
import { GAP, Inline, SettingsBlock, SettingsSection } from "@repo/ui";
import { formatTrendMove } from "@repo/ui/admin-format";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AdminSection, STAT_LAYOUT, StatCards, type StatSpec } from "../admin/charts/stat-card.js";
import { billingActivityQuery, billingTokensQuery } from "../billing.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { DayStackChart, DayStackChartSkeleton } from "./usage-by-day.js";
import { defaultUsageRange, UsageRangePicker, usageToday } from "./usage-range.js";

const WORDS = {
  caption: (range: DayRange) => `${formatDayRange(range.from, range.to)} (UTC)`,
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
  TOKENS_READ_FAILED: "Usage could not be read.",
  NO_INPUT: "No input tokens",
  UNKNOWN: "—",
  against: (move: string, days: number) => `${move} against the ${days} days before`,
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
): RangeFigures {
  const rows =
    member === undefined ? tokens.rows : tokens.rows.filter((row) => row.userId === member);

  const sum = (pick: (row: BillingTokensAnswer["rows"][number]) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);

  return {
    inputTokens: sum((row) => row.inputTokens),
    tokens: sum((row) => row.inputTokens + row.outputTokens),
    cachedInputTokens: sum((row) => Math.min(row.cachedInputTokens, row.inputTokens)),
    activity: activityOf(activity, member),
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
  member: string | undefined,
): PriorFigures {
  const range = steppedRange(answerRange(answer), -1);
  const offered = answer.months.some((month) => month <= range.to.slice(0, 7));

  const tokens = useQuery({
    ...billingTokensQuery(workspaceId, range, manages, member),
    enabled: offered,
  });

  const activity = useQuery({
    ...billingActivityQuery(workspaceId, range, manages, member),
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
    figures: tokensRead === undefined ? undefined : figuresOf(tokensRead, activityRead, member),
    settled,
  };
}

function modelName(model: string | null): string {
  return model === null ? WORDS.UNKNOWN_MODEL : modelLabel(model);
}

function TokensByDay({
  answer,
  member,
}: {
  answer: BillingTokensAnswer;
  member: string | undefined;
}): React.JSX.Element {
  const days =
    member === undefined ? answer.days : answer.days.filter((row) => row.userId === member);

  return (
    <SettingsSection>
      <SettingsBlock>
        <DayStackChart
          days={rangeDays(rangeThrough(answerRange(answer), dayOf(new Date(answer.generatedAt))))}
          generatedAt={answer.generatedAt}
          entries={days.map((row) => ({ day: row.day, key: row.model, value: row.tokens }))}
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

function useOverview(
  workspaceId: string,
  range: DayRange,
  answer: BillingTokensAnswer,
  manages: boolean,
  member: string | undefined,
): Overview | undefined {
  const read = answerRange(answer);
  const activity = useQuery(billingActivityQuery(workspaceId, range, manages, member));
  const prior = usePriorFigures(workspaceId, answer, manages, member);

  const activityRead =
    activity.data !== undefined && sameRange(answerRange(activity.data), read)
      ? activity.data
      : undefined;

  const activitySettled = activityRead !== undefined || activity.isError;

  return activitySettled && prior.settled
    ? { shown: figuresOf(answer, activityRead, member), prior }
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
  const overview = useOverview(workspaceId, range, answer, manages, userId);

  return (
    <ReplayMask>
      <StatCards layout={STAT_LAYOUT.PAIRS} stats={OVERVIEW_STATS} data={overview} />
    </ReplayMask>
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
  filter?: React.ReactNode;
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
  filter,
  onRange,
}: {
  workspaceId: string;
  range: DayRange;
  today: string;
  answer: BillingTokensAnswer;
  manages: boolean;
  member?: string | undefined;
  filter?: React.ReactNode;
  onRange: (range: DayRange) => void;
}): React.JSX.Element {
  const overview = useOverview(workspaceId, range, answer, manages, member);

  return (
    <>
      <OverviewTiles
        overview={overview}
        caption={WORDS.caption(answerRange(answer))}
        action={<OverviewControls range={range} today={today} filter={filter} onRange={onRange} />}
      />
      <TokensByDay answer={answer} member={member} />
    </>
  );
}

export function UsageOverviewSkeleton({
  range,
  today,
  filter,
  onRange,
}: {
  range: DayRange;
  today: string;
  filter?: React.ReactNode;
  onRange: (range: DayRange) => void;
}): React.JSX.Element {
  return (
    <>
      <OverviewTiles
        overview={undefined}
        caption={WORDS.caption(range)}
        action={<OverviewControls range={range} today={today} filter={filter} onRange={onRange} />}
      />
      <TokensByDaySkeleton />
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

  return <StatCards layout={STAT_LAYOUT.PAIRS} stats={OVERVIEW_STATS} data={undefined} />;
}
