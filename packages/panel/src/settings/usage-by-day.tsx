import type { BillingDailyUsageAnswer } from "@repo/features/billing-wire";
import { formatCompact, formatUsd } from "@repo/features/number-format";
import { formatMonth } from "@repo/features/time-format";
import { loadingWords } from "@repo/features/words";
import {
  GAP,
  SETTINGS_SKELETON_CONTROL,
  SettingsBlock,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
  SKELETON_KIND,
  Skeleton,
  Stack,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import type { ChartConfig } from "@repo/ui/chart";
import { DailyBars } from "@repo/ui/daily-bars";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { barTopRadius } from "../admin/charts/bar-radius.js";
import { ChartEmpty, PlotBox, SeriesLegend } from "../admin/charts/chart-frame.js";
import { SelectRow } from "./select-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const WORDS = {
  CAPTION: "What cloud agents cost each day, by when each session ended, in UTC.",
  MONTH: "Month",
  NONE: "No usage in this month.",
  REST: "Everyone else",
  READING: "usage by day",
} as const;

const SERIES = [
  { key: "first", fill: "var(--ui-color-chart-1)" },
  { key: "second", fill: "var(--ui-color-chart-2)" },
  { key: "third", fill: "var(--ui-color-chart-3)" },
  { key: "fourth", fill: "var(--ui-color-chart-4)" },
  { key: "rest", fill: "var(--ui-color-chart-5)" },
] as const;

const PLOT_HEIGHT = "12rem";

const MICRO_USD_PER_USD = 1_000_000;

const DAY_MS = 86_400_000;

const MONTH_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.SELECT],
};

type StackKey = string | null;

interface DayEntry {
  readonly day: string;
  readonly key: StackKey;
  readonly value: number;
}

interface DrawnSeries {
  readonly key: string;
  readonly fill: string;
  readonly label: string;
  readonly members: readonly StackKey[];
}

function monthDays(month: string, generatedAt: number): readonly string[] {
  const first = Date.parse(`${month}-01T00:00:00Z`);
  const [year = 0, index = 1] = month.split("-").map(Number);
  const next = Date.UTC(year, index, 1);
  const last = Math.min(next - DAY_MS, generatedAt);
  const days: string[] = [];

  for (let at = first; at <= last; at += DAY_MS) days.push(new Date(at).toISOString().slice(0, 10));

  return days;
}

function rankedKeys(entries: readonly DayEntry[]): readonly StackKey[] {
  const totals = new Map<StackKey, number>();

  for (const entry of entries) totals.set(entry.key, (totals.get(entry.key) ?? 0) + entry.value);

  return [...totals.entries()].toSorted((a, b) => b[1] - a[1]).map(([key]) => key);
}

function seriesOf(
  keys: readonly StackKey[],
  nameOf: (key: StackKey) => string,
  restLabel: string,
): readonly DrawnSeries[] {
  const own = keys.length <= SERIES.length ? keys : keys.slice(0, SERIES.length - 1);
  const rest = keys.slice(own.length);

  const drawn = own.map((key, at) => ({
    key: SERIES[at]?.key ?? SERIES[0].key,
    fill: SERIES[at]?.fill ?? SERIES[0].fill,
    label: nameOf(key),
    members: [key],
  }));

  if (rest.length === 0) return drawn;
  const last = SERIES[SERIES.length - 1] ?? SERIES[0];

  return [...drawn, { key: last.key, fill: last.fill, label: restLabel, members: rest }];
}

function chartRows(
  days: readonly string[],
  entries: readonly DayEntry[],
  series: readonly DrawnSeries[],
): readonly ({ day: string } & Record<string, number | string>)[] {
  const seriesOfKey = new Map<StackKey, string>();

  for (const each of series) for (const member of each.members) seriesOfKey.set(member, each.key);
  const byDay = new Map<string, Map<string, number>>();

  for (const entry of entries) {
    const key = seriesOfKey.get(entry.key);

    if (key === undefined) continue;
    const day = byDay.get(entry.day) ?? new Map<string, number>();
    day.set(key, (day.get(key) ?? 0) + entry.value);
    byDay.set(entry.day, day);
  }

  return days.map((day) => ({
    day,
    ...Object.fromEntries(series.map((each) => [each.key, byDay.get(day)?.get(each.key) ?? 0])),
  }));
}

function MonthSelectRow({
  month,
  months,
  onMonth,
}: {
  month: string;
  months: readonly string[];
  onMonth: (month: string) => void;
}): React.JSX.Element {
  return (
    <SelectRow
      label={WORDS.MONTH}
      labelReplayUnmasked
      value={month}
      options={months.map((each) => ({ value: each, label: formatMonth(each) }))}
      parse={(raw) => months.find((each) => each === raw)}
      onChange={onMonth}
    />
  );
}

function MonthSelectRowSkeleton({ label }: { label: string }): React.JSX.Element {
  return <SettingsRowsSkeleton label={loadingWords(label)} rows={[MONTH_ROW_SKELETON]} />;
}

export function DayStackChart({
  days,
  generatedAt,
  entries,
  nameOf,
  restLabel,
  emptyWords,
  emptyAction,
  tick,
  valueFormatter,
}: {
  days: readonly string[];
  generatedAt: number;
  entries: readonly DayEntry[];
  nameOf: (key: StackKey) => string;
  restLabel: string;
  emptyWords: ReactNode;
  emptyAction?: ReactNode;
  tick: (value: number) => string;
  valueFormatter: (value: number) => string;
}): React.JSX.Element {
  if (entries.every((entry) => entry.value === 0)) {
    return <ChartEmpty action={emptyAction}>{emptyWords}</ChartEmpty>;
  }

  const series = seriesOf(rankedKeys(entries), nameOf, restLabel);

  const config: ChartConfig = Object.fromEntries(
    series.map((each) => [each.key, { label: each.label, color: each.fill }]),
  );

  return (
    <ReplayMask>
      <Stack gap={GAP.FIELD}>
        <DailyBars
          config={config}
          data={chartRows(days, entries, series)}
          series={series}
          stack="usage"
          axis={{ width: 56, tickFormatter: tick }}
          height={PLOT_HEIGHT}
          radius={barTopRadius()}
          generatedAt={generatedAt}
          valueFormatter={valueFormatter}
        />
        <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          <SeriesLegend
            series={series.map((each) => ({ key: each.key, label: each.label, color: each.fill }))}
          />
        </Text>
      </Stack>
    </ReplayMask>
  );
}

export function DayStackChartSkeleton(): React.JSX.Element {
  return (
    <PlotBox height={PLOT_HEIGHT}>
      <Skeleton kind={SKELETON_KIND.BLOCK} />
    </PlotBox>
  );
}

export function UsageByDaySection({
  answer,
  days,
  nameOf,
  onMonth,
}: {
  answer: BillingDailyUsageAnswer;
  days: BillingDailyUsageAnswer["days"];
  nameOf: (spender: StackKey) => string;
  onMonth: (month: string) => void;
}): React.JSX.Element {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.BILLING_DAILY)} caption={WORDS.CAPTION}>
      <MonthSelectRow month={answer.month} months={answer.months} onMonth={onMonth} />
      <SettingsBlock>
        <DayStackChart
          days={monthDays(answer.month, answer.generatedAt)}
          generatedAt={answer.generatedAt}
          entries={days.map((row) => ({
            day: row.day,
            key: row.userId,
            value: row.amountMicroUsd / MICRO_USD_PER_USD,
          }))}
          nameOf={nameOf}
          restLabel={WORDS.REST}
          emptyWords={WORDS.NONE}
          tick={(value) => `$${formatCompact(value)}`}
          valueFormatter={formatUsd}
        />
      </SettingsBlock>
    </SettingsSection>
  );
}

export function UsageByDaySkeleton(): React.JSX.Element {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.BILLING_DAILY)} caption={WORDS.CAPTION}>
      <MonthSelectRowSkeleton label={WORDS.READING} />
      <SettingsBlock>
        <DayStackChartSkeleton />
      </SettingsBlock>
    </SettingsSection>
  );
}
