import { BILLING_RANGE_MAX_DAYS } from "@repo/features/billing-wire";
import { readerZone } from "@repo/features/date-mention";
import {
  cappedRange,
  type DayRange,
  dayIn,
  lastDays,
  monthRange,
  namedZoneOrUtc,
  previousMonth,
  rangeThrough,
  steppedRange,
} from "@repo/features/day-range";
import { formatDayRange } from "@repo/features/time-format";
import { DateRangePicker, type DateRangePreset } from "@repo/ui";

const USAGE_RANGE = {
  WEEK: "week",
  MONTH_OF_DAYS: "month-of-days",
  QUARTER_OF_DAYS: "quarter-of-days",
  THIS_MONTH: "this-month",
  LAST_MONTH: "last-month",
} as const;

type UsageRange = (typeof USAGE_RANGE)[keyof typeof USAGE_RANGE];

export const USAGE_RANGE_LABEL = "Dates";

const WORDS = {
  WEEK: "Last 7 days",
  MONTH_OF_DAYS: "Last 30 days",
  QUARTER_OF_DAYS: "Last 90 days",
  THIS_MONTH: "This month",
  LAST_MONTH: "Last month",
} as const;

const DEFAULT_DAYS = 30;

function presetsOf(today: string): readonly DateRangePreset<UsageRange>[] {
  const month = today.slice(0, 7);

  return [
    { value: USAGE_RANGE.WEEK, label: WORDS.WEEK, range: lastDays(today, 7) },
    { value: USAGE_RANGE.MONTH_OF_DAYS, label: WORDS.MONTH_OF_DAYS, range: lastDays(today, 30) },
    {
      value: USAGE_RANGE.QUARTER_OF_DAYS,
      label: WORDS.QUARTER_OF_DAYS,
      range: lastDays(today, BILLING_RANGE_MAX_DAYS),
    },
    {
      value: USAGE_RANGE.THIS_MONTH,
      label: WORDS.THIS_MONTH,
      range: rangeThrough(monthRange(month), today),
    },
    {
      value: USAGE_RANGE.LAST_MONTH,
      label: WORDS.LAST_MONTH,
      range: monthRange(previousMonth(month)),
    },
  ];
}

export function usageDay(epochMs: number): string {
  return dayIn(new Date(epochMs), namedZoneOrUtc(readerZone()));
}

export function usageToday(): string {
  return usageDay(Date.now());
}

export function defaultUsageRange(today: string): DayRange {
  return lastDays(today, DEFAULT_DAYS);
}

export function UsageRangePicker({
  range,
  today,
  onRange,
}: {
  range: DayRange;
  today: string;
  onRange: (range: DayRange) => void;
}): React.JSX.Element {
  return (
    <DateRangePicker
      label={USAGE_RANGE_LABEL}
      value={range}
      dates={formatDayRange(range.from, range.to)}
      earlier={steppedRange(range, -1)}
      later={rangeThrough(steppedRange(range, 1), today)}
      today={today}
      presets={presetsOf(today)}
      maxDays={BILLING_RANGE_MAX_DAYS}
      onChange={(picked) => onRange(cappedRange(picked, BILLING_RANGE_MAX_DAYS))}
    />
  );
}
