import type { PlanUsageRow } from "@repo/features/plan-usage-model";
import { untilText } from "@repo/features/time-format";
import { TIME_LOOK } from "@repo/features/time-look";
import { meterPercent, meterWords, type UsageDisplayMode } from "@repo/features/usage-display";
import { loadingWords } from "@repo/features/words";
import {
  cn,
  OneLine,
  PROGRESS_SIZE,
  PROGRESS_TONE,
  PROGRESS_WIDTH,
  Progress,
  type ProgressWidth,
  Skeleton,
  SkeletonRegion,
  useMinute,
} from "@repo/ui";
import { Time } from "./time.js";
import { useUsageDisplayMode } from "./usage-preferences.js";

export const USAGE_METERS_WIDTH = {
  METER: "meter",
  FILL: "fill",
} as const;

export type UsageMetersWidth = (typeof USAGE_METERS_WIDTH)[keyof typeof USAGE_METERS_WIDTH];

const WIDTHS = {
  [USAGE_METERS_WIDTH.METER]: {
    grid: "w-fit max-w-full grid-cols-usage-meters",
    bar: PROGRESS_WIDTH.METER,
  },
  [USAGE_METERS_WIDTH.FILL]: {
    grid: "w-full grid-cols-usage-meters-fill",
    bar: PROGRESS_WIDTH.FILL,
  },
} as const satisfies Record<UsageMetersWidth, { grid: string; bar: string }>;

function Cell({
  words,
  sizes,
  className,
  children,
}: {
  words: string;
  sizes: readonly string[];
  className: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <span className={cn("grid items-center", className)}>
      {children ?? <span className="col-start-1 row-start-1">{words}</span>}
      {sizes
        .filter((size) => size !== words)
        .map((size) => (
          <span key={size} className="invisible col-start-1 row-start-1" aria-hidden>
            {size}
          </span>
        ))}
    </span>
  );
}

function columnWords(rows: readonly PlanUsageRow[], mode: UsageDisplayMode, now: number) {
  const unique = (words: readonly string[]) => [...new Set(words)];

  return {
    labels: unique(rows.map((row) => row.label)),
    percents: unique(rows.map((row) => meterWords(row.usedPercent, mode))),
    resets: unique(
      rows.flatMap((row) => (row.resetsAt === undefined ? [] : [untilText(row.resetsAt, now)])),
    ),
  };
}

function MeterBar({
  row,
  mode,
  width,
}: {
  row: PlanUsageRow;
  mode: UsageDisplayMode;
  width: ProgressWidth;
}): React.JSX.Element {
  return (
    <Progress
      value={meterPercent(row.usedPercent, mode)}
      tone={row.full === true ? PROGRESS_TONE.ATTENTION : PROGRESS_TONE.WORKING}
      width={width}
      size={PROGRESS_SIZE.THIN}
      mark={row.stopAtPercent === undefined ? undefined : meterPercent(row.stopAtPercent, mode)}
    />
  );
}

export function StackedUsageMeters({
  rows,
  endOf,
}: {
  rows: readonly PlanUsageRow[];
  endOf: (at: number) => React.ReactNode;
}): React.JSX.Element {
  const now = useMinute();
  const mode = useUsageDisplayMode();

  return (
    <div className="ui-usage-meters flex flex-col gap-ui-6 text-caption">
      {rows.map((row, at) => (
        <div key={row.label} className="flex items-center gap-ui-8" data-window={row.label}>
          <div className="flex min-w-0 flex-1 flex-col gap-ui-4">
            <span className="flex items-baseline gap-ui-8">
              <OneLine className="min-w-0 flex-1">{row.label}</OneLine>
              {row.resetsAt === undefined ? null : (
                <Time
                  at={row.resetsAt}
                  now={now}
                  look={TIME_LOOK.UNTIL}
                  hint
                  className="flex-none text-muted-foreground"
                />
              )}
              <span className="flex-none tabular-nums">{meterWords(row.usedPercent, mode)}</span>
            </span>
            <MeterBar row={row} mode={mode} width={PROGRESS_WIDTH.FILL} />
          </div>
          <span className="flex size-control-compact flex-none items-center justify-center">
            {endOf(at)}
          </span>
        </div>
      ))}
    </div>
  );
}

export function UsageMeters({
  rows,
  heard,
  width = USAGE_METERS_WIDTH.METER,
  alignWith = rows,
}: {
  rows: readonly PlanUsageRow[];
  heard?: string | undefined;
  width?: UsageMetersWidth | undefined;
  alignWith?: readonly PlanUsageRow[] | undefined;
}): React.JSX.Element {
  const { grid, bar } = WIDTHS[width];
  const now = useMinute();
  const mode = useUsageDisplayMode();
  const sizes = columnWords(alignWith, mode, now);

  return (
    <div className="ui-usage-meters flex flex-col gap-ui-4 text-caption">
      <div className={cn("grid items-center gap-x-ui-8 gap-y-ui-4", grid)}>
        {rows.map((row) => (
          <div key={row.label} className="contents" data-window={row.label}>
            <Cell words={row.label} sizes={sizes.labels} className="text-muted-foreground" />
            <MeterBar row={row} mode={mode} width={bar} />
            <Cell
              words={meterWords(row.usedPercent, mode)}
              sizes={sizes.percents}
              className="justify-items-end tabular-nums"
            />
            <Cell
              words={row.resetsAt === undefined ? "" : untilText(row.resetsAt, now)}
              sizes={sizes.resets}
              className="text-muted-foreground"
            >
              {row.resetsAt === undefined ? null : (
                <Time
                  at={row.resetsAt}
                  now={now}
                  look={TIME_LOOK.UNTIL}
                  hint
                  className="col-start-1 row-start-1"
                />
              )}
            </Cell>
          </div>
        ))}
      </div>
      {heard === undefined ? null : <span className="text-muted-foreground">{heard}</span>}
    </div>
  );
}

export function SettingsRowUsage({
  rows,
  heard,
  alignWith,
}: {
  rows: readonly PlanUsageRow[];
  heard?: string | undefined;
  alignWith?: readonly PlanUsageRow[] | undefined;
}): React.JSX.Element {
  return (
    <span className="ui-settings-row-usage mt-ui-6 block">
      <UsageMeters rows={rows} heard={heard} alignWith={alignWith} />
    </span>
  );
}

const HOUR_MS = 60 * 60 * 1000;

const EXPECTED_WINDOWS = [
  { label: "5-hour", resetsIn: 5 * HOUR_MS },
  { label: "Weekly", resetsIn: 6 * 24 * HOUR_MS },
] as const;

function HeldPlace({
  held,
  children,
}: {
  held: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-1 items-center">
      <div className="invisible col-start-1 row-start-1" aria-hidden>
        {held}
      </div>
      <div className="col-start-1 row-start-1 flex flex-col gap-ui-4 text-caption">{children}</div>
    </div>
  );
}

export function SettingsRowUsageSkeleton({
  alignWith,
}: {
  alignWith: readonly PlanUsageRow[];
}): React.JSX.Element {
  const now = useMinute();

  const expected = EXPECTED_WINDOWS.map(({ label, resetsIn }) => ({
    label,
    usedPercent: 50,
    resetsAt: now + resetsIn,
  }));

  return (
    <SkeletonRegion label={loadingWords("plan usage")}>
      <HeldPlace
        held={
          <SettingsRowUsage
            rows={expected}
            heard="Updated just now"
            alignWith={[...alignWith, ...expected]}
          />
        }
      >
        <Skeleton width="20em" />
        <Skeleton width="12em" />
      </HeldPlace>
    </SkeletonRegion>
  );
}
