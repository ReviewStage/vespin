import {
  cappedRange,
  type DayRange,
  lastDays,
  monthRange,
  rangeThrough,
  steppedRange,
} from "@repo/features/day-range";
import { formatDayRange } from "@repo/features/time-format";
import { DateRangeChip, DateRangePicker, type DateRangePreset } from "@repo/ui";
import { useState } from "react";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const TODAY = "2026-10-20";

const PRESETS: readonly DateRangePreset<string>[] = [
  { value: "7", label: "Last 7 days", range: lastDays(TODAY, 7) },
  { value: "30", label: "Last 30 days", range: lastDays(TODAY, 30) },
  { value: "90", label: "Last 90 days", range: lastDays(TODAY, 90) },
  { value: "september", label: "Last month", range: monthRange("2026-09") },
];

function Picker({ from }: { from: DayRange }): React.JSX.Element {
  const [range, setRange] = useState(from);

  return (
    <DateRangePicker
      label="Dates"
      value={range}
      dates={formatDayRange(range.from, range.to)}
      earlier={steppedRange(range, -1)}
      later={rangeThrough(steppedRange(range, 1), TODAY)}
      today={TODAY}
      presets={PRESETS}
      maxDays={90}
      onChange={(picked) => setRange(cappedRange(picked, 90))}
    />
  );
}

function Chip(): React.JSX.Element {
  const [range, setRange] = useState<DayRange | undefined>(undefined);

  return (
    <DateRangeChip
      label="Date"
      words={range === undefined ? "Any time" : `${range.from} – ${range.to}`}
      value={range}
      today={TODAY}
      presets={PRESETS}
      cleared={{ value: "any", label: "Any time" }}
      onChange={setRange}
    />
  );
}

function DateRangePickers(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="date-range-preset" title="A preset">
        <Picker from={lastDays(TODAY, 30)} />
      </CatalogSection>
      <CatalogSection id="date-range-custom" title="Custom days">
        <Picker from={{ from: "2026-09-06", to: "2026-09-19" }} />
      </CatalogSection>
      <CatalogSection id="date-range-chip" title="A filter chip that may hold no range">
        <Chip />
      </CatalogSection>
    </>
  );
}

export const DATE_RANGE_PICKER_EXAMPLE: Example = {
  id: "date-range-picker",
  title: "Date range picker",
  Render: DateRangePickers,
};
