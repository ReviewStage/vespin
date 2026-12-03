/**
 * usage-by-day.tsx -- Settings › Billing's Usage by day: the month to read, and its days as bars stacked by member.
 *
 * The month is picked from the months the ledger holds usage in, this one
 * always among them, and every section of the page reading a month follows
 * it. Each day of the month, up to today in this one, is a column of the
 * members' charges that day, the most costly members a series each and the
 * rest one more, so a day's height is its whole cost and its bands say whose
 * it was; today's column wears the partial-day fade, since its sessions are
 * still ending. A month with nothing charged says so rather than drawing a
 * flat row of zeros. Names and amounts are a member's own, so session replay
 * masks the plot and its legend.
 */

import type { BillingDailyUsageAnswer } from "@repo/features/billing-wire";
import { formatCompact, formatUsd } from "@repo/features/number-format";
import { formatMonth } from "@repo/features/time-format";
import { readingWords } from "@repo/features/words";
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
import { barTopRadius } from "../admin/charts/bar-radius.js";
import { ChartEmpty, PlotBox, SeriesLegend } from "../admin/charts/chart-frame.js";
import { SelectRow } from "./select-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

/** The words the section says. */
const WORDS = {
  CAPTION: "What cloud agents cost each day, by when each session ended, in UTC.",
  MONTH: "Month",
  NONE: "No usage in this month.",
  REST: "Everyone else",
  READING: "usage by day",
} as const;

/** The series a month's members are drawn in, the most costly first, and the rest last in the muted ink. */
const SERIES = [
  { key: "first", fill: "var(--ui-color-chart-1)" },
  { key: "second", fill: "var(--ui-color-chart-2)" },
  { key: "third", fill: "var(--ui-color-chart-3)" },
  { key: "fourth", fill: "var(--ui-color-chart-4)" },
  { key: "rest", fill: "var(--ui-color-chart-5)" },
] as const;

/** The plot's height, which the chart and its skeleton both stand. */
const PLOT_HEIGHT = "12rem";

const MICRO_USD_PER_USD = 1_000_000;

const DAY_MS = 86_400_000;

/** The month's row while it is read: a pop-up. */
const MONTH_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.SELECT],
};

/** Who a member of the month is, as the chart names them: a member's id, or null for the usage that was no member's. */
type Spender = string | null;

/** One series drawn: its key and ink, and whom it stands for, every spender past the first four where it is the rest. */
interface DrawnSeries {
  readonly key: string;
  readonly fill: string;
  readonly label: string;
  readonly spenders: readonly Spender[];
}

/** The days of the month the chart draws, `YYYY-MM-DD`: every one, or those up to the day read in this month. */
function monthDays(month: string, generatedAt: number): readonly string[] {
  const first = Date.parse(`${month}-01T00:00:00Z`);
  const [year = 0, index = 1] = month.split("-").map(Number);
  const next = Date.UTC(year, index, 1);
  const last = Math.min(next - DAY_MS, generatedAt);
  const days: string[] = [];

  for (let at = first; at <= last; at += DAY_MS) days.push(new Date(at).toISOString().slice(0, 10));

  return days;
}

/** The month's spenders, the most costly over the month first. */
function rankedSpenders(days: BillingDailyUsageAnswer["days"]): readonly Spender[] {
  const totals = new Map<Spender, number>();

  for (const row of days)
    totals.set(row.userId, (totals.get(row.userId) ?? 0) + row.amountMicroUsd);

  return [...totals.entries()].toSorted((a, b) => b[1] - a[1]).map(([spender]) => spender);
}

/** The series the spenders are drawn in: one each where they fit, else the first four and the rest together. */
function seriesOf(
  spenders: readonly Spender[],
  nameOf: (spender: Spender) => string,
): readonly DrawnSeries[] {
  const own = spenders.length <= SERIES.length ? spenders : spenders.slice(0, SERIES.length - 1);
  const rest = spenders.slice(own.length);

  const drawn = own.map((spender, at) => ({
    key: SERIES[at]?.key ?? SERIES[0].key,
    fill: SERIES[at]?.fill ?? SERIES[0].fill,
    label: nameOf(spender),
    spenders: [spender],
  }));

  if (rest.length === 0) return drawn;
  const last = SERIES[SERIES.length - 1] ?? SERIES[0];

  return [...drawn, { key: last.key, fill: last.fill, label: WORDS.REST, spenders: rest }];
}

/** Each day of the month as the chart reads it: the day, and each series' dollars that day. */
function chartRows(
  answer: BillingDailyUsageAnswer,
  days: BillingDailyUsageAnswer["days"],
  series: readonly DrawnSeries[],
): readonly ({ day: string } & Record<string, number | string>)[] {
  const seriesOfSpender = new Map<Spender, string>();

  for (const each of series)
    for (const spender of each.spenders) seriesOfSpender.set(spender, each.key);
  const byDay = new Map<string, Map<string, number>>();

  for (const row of days) {
    const key = seriesOfSpender.get(row.userId);

    if (key === undefined) continue;
    const day = byDay.get(row.day) ?? new Map<string, number>();
    day.set(key, (day.get(key) ?? 0) + row.amountMicroUsd);
    byDay.set(row.day, day);
  }

  return monthDays(answer.month, answer.generatedAt).map((day) => ({
    day,
    ...Object.fromEntries(
      series.map((each) => [each.key, (byDay.get(day)?.get(each.key) ?? 0) / MICRO_USD_PER_USD]),
    ),
  }));
}

/** The month's days as stacked bars, or a line where nothing was charged. */
function UsageChart({
  answer,
  days,
  nameOf,
}: {
  answer: BillingDailyUsageAnswer;
  days: BillingDailyUsageAnswer["days"];
  nameOf: (spender: Spender) => string;
}): React.JSX.Element {
  const series = seriesOf(rankedSpenders(days), nameOf);

  if (days.every((row) => row.amountMicroUsd === 0)) return <ChartEmpty>{WORDS.NONE}</ChartEmpty>;

  const config: ChartConfig = Object.fromEntries(
    series.map((each) => [each.key, { label: each.label, color: each.fill }]),
  );

  return (
    <ReplayMask>
      <Stack gap={GAP.FIELD}>
        <DailyBars
          config={config}
          data={chartRows(answer, days, series)}
          series={series}
          stack="usage"
          axis={{ width: 56, tickFormatter: (value: number) => `$${formatCompact(value)}` }}
          height={PLOT_HEIGHT}
          radius={barTopRadius()}
          generatedAt={answer.generatedAt}
          valueFormatter={formatUsd}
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

/**
 * Usage by day: the month's pop-up over its days' bars. `days` are the
 * rows the reader may read of the answer, every member's to an owner or
 * admin and their own to a member, and `nameOf` names each spender.
 */
export function UsageByDaySection({
  answer,
  days,
  nameOf,
  onMonth,
}: {
  answer: BillingDailyUsageAnswer;
  days: BillingDailyUsageAnswer["days"];
  nameOf: (spender: Spender) => string;
  onMonth: (month: string) => void;
}): React.JSX.Element {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.BILLING_DAILY)} caption={WORDS.CAPTION}>
      <SelectRow
        label={WORDS.MONTH}
        labelReplayUnmasked
        value={answer.month}
        options={answer.months.map((month) => ({ value: month, label: formatMonth(month) }))}
        parse={(raw) => answer.months.find((month) => month === raw)}
        onChange={onMonth}
      />
      <SettingsBlock>
        <UsageChart answer={answer} days={days} nameOf={nameOf} />
      </SettingsBlock>
    </SettingsSection>
  );
}

/** Usage by day while its month is read: the pop-up's row, and the plot's block. */
export function UsageByDaySkeleton(): React.JSX.Element {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.BILLING_DAILY)} caption={WORDS.CAPTION}>
      <SettingsRowsSkeleton label={readingWords(WORDS.READING)} rows={[MONTH_ROW_SKELETON]} />
      <SettingsBlock>
        <PlotBox height={PLOT_HEIGHT}>
          <Skeleton kind={SKELETON_KIND.BLOCK} />
        </PlotBox>
      </SettingsBlock>
    </SettingsSection>
  );
}
