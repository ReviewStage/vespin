import { type AdminCostDay, COST_SOURCE, type CostSource } from "@repo/features/admin-cost-wire";
import { formatCompact } from "@repo/features/number-format";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { ChartConfig } from "@repo/ui/chart";
import { DailyBars } from "@repo/ui/daily-bars";
import { seriesHasNoData } from "@repo/ui/daily-series";
import { retiredTitle } from "../chrome/notes.js";
import { barTopRadius } from "./bar-radius.js";
import { ChartEmpty, ChartFrame, ChartFrameSkeleton, SeriesLegend } from "./chart-frame.js";

const COST_CHART = {
  [COST_SOURCE.AGENTS]: { label: "Agents", color: "var(--ui-color-chart-1)" },
  [COST_SOURCE.APP]: {
    label: retiredTitle(`${PRODUCT_NAME}'s own turns`),
    color: "var(--ui-color-chart-2)",
  },
  [COST_SOURCE.DICTATION]: { label: "Dictation", color: "var(--ui-color-chart-3)" },
} as const satisfies ChartConfig;

const SOURCES: readonly CostSource[] = [COST_SOURCE.AGENTS, COST_SOURCE.DICTATION, COST_SOURCE.APP];

const COST_TITLE = "Daily list-price equivalent by source, USD";

const COST_PLOT_HEIGHT = "12rem";

const LEGEND_SERIES = SOURCES.map((source) => ({ key: source, ...COST_CHART[source] }));

export function CostChart({
  daily,
  generatedAt,
}: {
  daily: readonly AdminCostDay[];
  generatedAt: number;
}): React.JSX.Element {
  const totals = daily.map((day) => SOURCES.reduce((total, source) => total + day[source], 0));

  if (seriesHasNoData(totals)) {
    return (
      <ChartFrame title={COST_TITLE}>
        <ChartEmpty>No priced usage recorded in this window yet.</ChartEmpty>
      </ChartFrame>
    );
  }

  const data = daily.map((day) => ({
    day: day.day,
    ...Object.fromEntries(SOURCES.map((source) => [source, day[source]])),
  }));

  return (
    <ChartFrame title={COST_TITLE} legend={<SeriesLegend series={LEGEND_SERIES} />}>
      <DailyBars
        config={COST_CHART}
        data={data}
        series={SOURCES.map((source) => ({ key: source, fill: COST_CHART[source].color }))}
        stack="spend"
        axis={{ width: 56, tickFormatter: (value: number) => `$${formatCompact(value)}` }}
        height={COST_PLOT_HEIGHT}
        radius={barTopRadius()}
        generatedAt={generatedAt}
      />
    </ChartFrame>
  );
}

export function CostChartSkeleton(): React.JSX.Element {
  return (
    <ChartFrameSkeleton
      title={COST_TITLE}
      legend={<SeriesLegend series={LEGEND_SERIES} />}
      plot={COST_PLOT_HEIGHT}
    />
  );
}
