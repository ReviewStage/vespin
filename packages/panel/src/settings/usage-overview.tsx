import type { BillingActivityAnswer, BillingTokensAnswer } from "@repo/features/billing-wire";
import { modelLabel } from "@repo/features/model-label";
import { formatCompact, formatCount, formatPercent } from "@repo/features/number-format";
import { formatMonth } from "@repo/features/time-format";
import { SettingsBlock, SettingsSection } from "@repo/ui";
import { formatTrendMove } from "@repo/ui/admin-format";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useQuery } from "@tanstack/react-query";
import { AdminSection, STAT_LAYOUT, StatCards, type StatSpec } from "../admin/charts/stat-card.js";
import { billingActivityQuery, billingTokensQuery } from "../billing.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import {
  DayStackChart,
  DayStackChartSkeleton,
  MonthSelectRow,
  MonthSelectRowSkeleton,
} from "./usage-by-day.js";

const WORDS = {
  CAPTION: "The month every section below reads, in UTC. Activity always shows the trailing year.",
  UNKNOWN_MODEL: "Unknown model",
  OTHER_MODELS: "Other models",
  NONE_THIS_MONTH: "No tokens in this month.",
  TOKENS: "Tokens",
  AGENTS_STARTED: "Coding agents started",
  PULL_REQUESTS_MERGED: "Pull requests merged",
  CACHE_HIT: "Cache hit rate",
  NO_PRIOR: "No month before to compare",
  notCompared: (month: string) => `Couldn't compare with ${formatMonth(month)}`,
  UNREAD: "Couldn't be read",
  NO_INPUT: "No input tokens",
  UNKNOWN: "—",
  READING: "months",
  against: (move: string, month: string) => `${move} against ${formatMonth(month)}`,
  cached: (cached: number, input: number) =>
    `${formatCompact(cached)} of ${formatCompact(input)} input tokens`,
} as const;

interface MonthFigures {
  readonly month: string;
  readonly inputTokens: number;
  readonly tokens: number;
  readonly cachedInputTokens: number;
  readonly activity: BillingActivityAnswer | undefined;
}

interface PriorFigures {
  readonly month: string | undefined;
  readonly figures: MonthFigures | undefined;
  readonly settled: boolean;
}

interface Overview {
  readonly shown: MonthFigures;
  readonly priorMonth: string | undefined;
  readonly prior: MonthFigures | undefined;
}

function priorMonth(month: string): string {
  const [year = 0, index = 1] = month.split("-").map(Number);

  return new Date(Date.UTC(year, index - 2, 1)).toISOString().slice(0, 7);
}

function figuresOf(
  tokens: BillingTokensAnswer,
  activity: BillingActivityAnswer | undefined,
): MonthFigures {
  const sum = (pick: (row: BillingTokensAnswer["rows"][number]) => number) =>
    tokens.rows.reduce((total, row) => total + pick(row), 0);

  return {
    month: tokens.month,
    inputTokens: sum((row) => row.inputTokens),
    tokens: sum((row) => row.inputTokens + row.outputTokens),
    cachedInputTokens: sum((row) => Math.min(row.cachedInputTokens, row.inputTokens)),
    activity,
  };
}

function againstPrior(
  overview: Overview,
  pick: (figures: MonthFigures) => number | undefined,
): string {
  const recent = pick(overview.shown);
  const prior = overview.prior === undefined ? undefined : pick(overview.prior);

  if (recent === undefined) return WORDS.UNREAD;

  if (overview.priorMonth === undefined) return WORDS.NO_PRIOR;

  if (prior === undefined) return WORDS.notCompared(overview.priorMonth);

  return WORDS.against(formatTrendMove({ recent, prior }), overview.priorMonth);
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

function OverviewTiles({ overview }: { overview: Overview | undefined }): React.JSX.Element {
  return (
    <AdminSection>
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
  const month = priorMonth(answer.month);
  const offered = answer.months.includes(month);
  const tokens = useQuery({ ...billingTokensQuery(workspaceId, month, manages), enabled: offered });

  const activity = useQuery({
    ...billingActivityQuery(workspaceId, month, manages),
    enabled: offered,
  });

  const tokensRead = tokens.data?.month === month ? tokens.data : undefined;
  const activityRead = activity.data?.month === month ? activity.data : undefined;

  if (!offered) return { month: undefined, figures: undefined, settled: true };

  const settled =
    (tokensRead !== undefined || tokens.isError) &&
    (activityRead !== undefined || activity.isError);

  return {
    month,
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
          month={answer.month}
          generatedAt={answer.generatedAt}
          entries={answer.days.map((row) => ({ day: row.day, key: row.model, value: row.tokens }))}
          nameOf={modelName}
          restLabel={WORDS.OTHER_MODELS}
          emptyWords={WORDS.NONE_THIS_MONTH}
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
  month,
  answer,
  manages,
  onMonth,
}: {
  workspaceId: string;
  month: string | undefined;
  answer: BillingTokensAnswer;
  manages: boolean;
  onMonth: (month: string) => void;
}): React.JSX.Element {
  const activity = useQuery(billingActivityQuery(workspaceId, month, manages));
  const prior = usePriorFigures(workspaceId, answer, manages);
  const activityRead = activity.data?.month === answer.month ? activity.data : undefined;
  const activitySettled = activityRead !== undefined || activity.isError;

  const overview =
    activitySettled && prior.settled
      ? { shown: figuresOf(answer, activityRead), priorMonth: prior.month, prior: prior.figures }
      : undefined;

  return (
    <>
      <SettingsSection {...settingsSectionHead(SECTION.USAGE_OVERVIEW)} caption={WORDS.CAPTION}>
        <MonthSelectRow month={answer.month} months={answer.months} onMonth={onMonth} />
      </SettingsSection>
      <OverviewTiles overview={overview} />
      <TokensByDay answer={answer} />
    </>
  );
}

export function UsageOverviewSkeleton(): React.JSX.Element {
  return (
    <>
      <SettingsSection {...settingsSectionHead(SECTION.USAGE_OVERVIEW)} caption={WORDS.CAPTION}>
        <MonthSelectRowSkeleton label={WORDS.READING} />
      </SettingsSection>
      <OverviewTiles overview={undefined} />
      <TokensByDaySkeleton />
    </>
  );
}
