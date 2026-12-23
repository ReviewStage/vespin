import type {
  AutomationRunDailyAnswer,
  AutomationRunDailyDay,
} from "@repo/features/automation-wire";
import { dayOf, rangeDays, rangeThrough } from "@repo/features/day-range";
import { formatCompact, formatCount } from "@repo/features/number-format";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords } from "@repo/features/words";
import {
  Card,
  ErrorState,
  GAP,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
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
import { unreadShown } from "../failure-report.js";
import type { RunsDailyRead } from "./use-automation-runs.js";

const PLOT_HEIGHT = "8rem";

const Y_AXIS_WIDTH = 28;

const WORDS = {
  NONE: "No runs in these days.",
  READ_FAILED: "Couldn't load the runs chart.",
  READING: loadingWords("the runs chart"),
} as const;

const RUN_OUTCOME_SERIES = [
  { key: "succeeded", label: "Succeeded", fill: "var(--ui-color-complete)" },
  { key: "failed", label: "Failed", fill: "var(--ui-color-danger)" },
  { key: "skipped", label: "Skipped", fill: "var(--ui-color-chart-5)" },
  { key: "inProgress", label: "In progress", fill: "var(--ui-color-working)" },
] as const;

export function dailyRunChartRows(
  answer: AutomationRunDailyAnswer,
): readonly AutomationRunDailyDay[] {
  const byDay = new Map(answer.days.map((row) => [row.day, row]));

  const days = rangeDays(
    rangeThrough({ from: answer.from, to: answer.to }, dayOf(new Date(answer.generatedAt))),
  );

  return days.map(
    (day) => byDay.get(day) ?? { day, succeeded: 0, failed: 0, skipped: 0, inProgress: 0 },
  );
}

function activeOutcomeSeries(rows: readonly AutomationRunDailyDay[]) {
  return RUN_OUTCOME_SERIES.filter((each) => rows.some((row) => row[each.key] > 0));
}

export function AutomationRunsChartSkeleton(): React.JSX.Element {
  return (
    <Card>
      <SkeletonRegion label={WORDS.READING}>
        <PlotBox height={PLOT_HEIGHT}>
          <Skeleton kind={SKELETON_KIND.BLOCK} />
        </PlotBox>
      </SkeletonRegion>
    </Card>
  );
}

export function AutomationRunsChart({
  automationId,
  read,
  onRetry,
}: {
  automationId: string;
  read: RunsDailyRead;
  onRetry: () => void;
}): React.JSX.Element {
  if (read === undefined) return <AutomationRunsChartSkeleton />;

  if ("failed" in read) {
    return (
      <Card>
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.AUTOMATION_RUNS_READ, { automationId })}
          onRetry={onRetry}
        >
          {WORDS.READ_FAILED}
        </ErrorState>
      </Card>
    );
  }

  const rows = dailyRunChartRows(read.answer);
  const series = activeOutcomeSeries(rows);

  if (series.length === 0) {
    return (
      <Card>
        <ChartEmpty>{WORDS.NONE}</ChartEmpty>
      </Card>
    );
  }

  const config: ChartConfig = Object.fromEntries(
    series.map((each) => [each.key, { label: each.label, color: each.fill }]),
  );

  return (
    <Card>
      <ReplayMask>
        <Stack gap={GAP.FIELD}>
          <DailyBars
            config={config}
            data={rows}
            series={series}
            stack="runs"
            axis={{ width: Y_AXIS_WIDTH, allowDecimals: false, tickFormatter: formatCompact }}
            height={PLOT_HEIGHT}
            radius={barTopRadius()}
            generatedAt={read.answer.generatedAt}
            valueFormatter={formatCount}
          />
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            <SeriesLegend
              series={series.map((each) => ({
                key: each.key,
                label: each.label,
                color: each.fill,
              }))}
            />
          </Text>
        </Stack>
      </ReplayMask>
    </Card>
  );
}
