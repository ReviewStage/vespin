import { untilText } from "@repo/features/time-format";
import { TIME_LOOK } from "@repo/features/time-look";
import { loadingWords } from "@repo/features/words";
import {
  cn,
  PROGRESS_SIZE,
  PROGRESS_TONE,
  PROGRESS_WIDTH,
  Progress,
  type ProgressTone,
  Skeleton,
  SkeletonRegion,
  useMinute,
} from "@repo/ui";
import { Time } from "./time.js";

export interface UsageMeterRow {
  readonly label: string;
  readonly usedPercent: number;
  readonly resetsAt?: number | undefined;
  readonly tone?: ProgressTone | undefined;
  readonly stopAtPercent?: number | undefined;
}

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

function percentWords(usedPercent: number): string {
  return `${String(Math.round(usedPercent))}%`;
}

function Cell({
  words,
  sizes,
  className,
  children,
}: {
  words: string;
  sizes: readonly string[];
  className?: string | undefined;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <span className={cn("grid items-center", className)}>
      <span className="col-start-1 row-start-1">{children ?? words}</span>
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

function columnWords(rows: readonly UsageMeterRow[], now: number) {
  const unique = (words: readonly string[]) => [...new Set(words)];

  return {
    labels: unique(rows.map((row) => row.label)),
    percents: unique(rows.map((row) => percentWords(row.usedPercent))),
    resets: unique(
      rows.flatMap((row) => (row.resetsAt === undefined ? [] : [untilText(row.resetsAt, now)])),
    ),
  };
}

function MeterStack({
  grid,
  foot,
  children,
}: {
  grid: string;
  foot: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-usage-meters flex flex-col gap-ui-4 text-caption">
      <div className={cn("grid items-center gap-x-ui-8 gap-y-ui-4", grid)}>{children}</div>
      {foot}
    </div>
  );
}

function MeterLine({
  name,
  children,
}: {
  name?: string | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="contents" data-window={name}>
      {children}
    </div>
  );
}

export function UsageMeters({
  rows,
  heard,
  width = USAGE_METERS_WIDTH.METER,
  alignWith = rows,
}: {
  rows: readonly UsageMeterRow[];
  heard?: string | undefined;
  width?: UsageMetersWidth | undefined;
  alignWith?: readonly UsageMeterRow[] | undefined;
}): React.JSX.Element {
  const { grid, bar } = WIDTHS[width];
  const now = useMinute();
  const sizes = columnWords(alignWith, now);

  return (
    <MeterStack
      grid={grid}
      foot={heard === undefined ? null : <span className="text-muted-foreground">{heard}</span>}
    >
      {rows.map((row) => (
        <MeterLine key={row.label} name={row.label}>
          <Cell words={row.label} sizes={sizes.labels} className="text-muted-foreground" />
          <Progress
            value={row.usedPercent}
            tone={row.tone ?? PROGRESS_TONE.WORKING}
            width={bar}
            size={PROGRESS_SIZE.THIN}
            mark={row.stopAtPercent}
          />
          <Cell
            words={percentWords(row.usedPercent)}
            sizes={sizes.percents}
            className="justify-items-end tabular-nums"
          />
          <Cell
            words={row.resetsAt === undefined ? "" : untilText(row.resetsAt, now)}
            sizes={sizes.resets}
            className="text-muted-foreground"
          >
            {row.resetsAt === undefined ? null : (
              <Time at={row.resetsAt} now={now} look={TIME_LOOK.UNTIL} hint />
            )}
          </Cell>
        </MeterLine>
      ))}
    </MeterStack>
  );
}

function SettingsRowUsageBox({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <span className="ui-settings-row-usage mt-ui-6 block">{children}</span>;
}

export function SettingsRowUsage({
  rows,
  heard,
  alignWith,
}: {
  rows: readonly UsageMeterRow[];
  heard?: string | undefined;
  alignWith?: readonly UsageMeterRow[] | undefined;
}): React.JSX.Element {
  return (
    <SettingsRowUsageBox>
      <UsageMeters rows={rows} heard={heard} alignWith={alignWith} />
    </SettingsRowUsageBox>
  );
}

const HOUR_MS = 60 * 60 * 1000;

const SKELETON_WINDOWS = [
  { label: "5-hour", resetsIn: 5 * HOUR_MS },
  { label: "Weekly", resetsIn: 6 * 24 * HOUR_MS },
] as const;

export function SettingsRowUsageSkeleton({
  alignWith,
}: {
  alignWith: readonly UsageMeterRow[];
}): React.JSX.Element {
  const now = useMinute();

  const expected = SKELETON_WINDOWS.map(({ label, resetsIn }) => ({
    label,
    usedPercent: 50,
    resetsAt: now + resetsIn,
  }));

  const sizes = columnWords([...alignWith, ...expected], now);

  return (
    <SettingsRowUsageBox>
      <SkeletonRegion label={loadingWords("plan usage")}>
        <MeterStack grid={WIDTHS[USAGE_METERS_WIDTH.METER].grid} foot={<Skeleton width="8em" />}>
          {expected.map(({ label }) => (
            <MeterLine key={label}>
              <Cell words="" sizes={sizes.labels}>
                <Skeleton />
              </Cell>
              <Skeleton width="var(--container-progress)" />
              <Cell words="" sizes={sizes.percents}>
                <Skeleton />
              </Cell>
              <Cell words="" sizes={sizes.resets}>
                <Skeleton />
              </Cell>
            </MeterLine>
          ))}
        </MeterStack>
      </SkeletonRegion>
    </SettingsRowUsageBox>
  );
}
