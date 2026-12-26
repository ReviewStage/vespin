import {
  GAP,
  Inline,
  RetryButton,
  RollingNumber,
  SETTINGS_SECTION_FRAME,
  SettingsSection,
  Skeleton,
  Stack,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TrayCard,
} from "@repo/ui";
import { Fragment } from "react";

const METRIC_CARD_GROUPED =
  "shadow-[1px_0_0_var(--ui-color-border),0_1px_0_var(--ui-color-border)] p-(--ui-space-16) @min-[720px]/admin-section:flex-1 @min-[720px]/admin-section:basis-36";

const TRAY_UNPADDED = "[--ui-crd-pad:0px]";

const METRIC_CARD_GRID = "px-(--ui-space-20) pt-(--ui-space-20) pb-(--ui-space-16)";

const METRIC_GRID_LINES = "flex flex-col gap-(--ui-space-10)";

const METRIC_FIGURE = "whitespace-nowrap tabular-nums";

const SKELETON_LABEL_WIDTH = "60%";

const SKELETON_VALUE_WIDTH = "45%";

const SKELETON_HINT_WIDTH = "80%";

function MetricFrame({
  grouped,
  grid = false,
  title,
  children,
}: {
  grouped: boolean;
  grid?: boolean;
  title?: string | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  if (grid) {
    return (
      <TrayCard className={TRAY_UNPADDED} title={title}>
        <div className={METRIC_CARD_GRID}>{children}</div>
      </TrayCard>
    );
  }

  return grouped ? (
    <div className={METRIC_CARD_GROUPED} title={title}>
      {children}
    </div>
  ) : (
    <TrayCard title={title}>{children}</TrayCard>
  );
}

function MetricFigure({
  grid = false,
  children,
}: {
  grid?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className={METRIC_FIGURE}>
      <Text as={TEXT_ELEMENT.DIV} variant={grid ? TEXT_VARIANT.FIGURE : TEXT_VARIANT.TITLE}>
        {children}
      </Text>
    </div>
  );
}

function MetricLines({
  grid,
  label,
  hint,
  children,
}: {
  grid: boolean;
  label: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  if (grid) {
    return (
      <div className={METRIC_GRID_LINES}>
        <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.GROUP} className="text-foreground">
          {label}
        </Text>
        {children}
        {hint === undefined ? null : (
          <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {hint}
          </Text>
        )}
      </div>
    );
  }

  return (
    <Stack gap={GAP.CONTROL}>
      <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.LABEL} tone={TEXT_TONE.MUTED}>
        {label}
      </Text>
      <Stack gap={GAP.TIGHT}>
        {children}
        {hint === undefined ? null : (
          <Text as={TEXT_ELEMENT.DIV} tone={TEXT_TONE.MUTED}>
            {hint}
          </Text>
        )}
      </Stack>
    </Stack>
  );
}

export function MetricCard({
  label,
  hint,
  title,
  grouped = false,
  grid = false,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  title?: string | undefined;
  grouped?: boolean;
  grid?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <MetricFrame grouped={grouped} grid={grid} title={title}>
      <MetricLines grid={grid} label={label} hint={hint}>
        {children}
      </MetricLines>
    </MetricFrame>
  );
}

function StatCard({
  label,
  value,
  amount,
  hint,
  title,
  onRetry,
  grouped = false,
  grid = false,
}: {
  label: string;
  value: string;
  amount?: number | null | undefined;
  hint?: React.ReactNode;
  title?: string | undefined;
  onRetry?: (() => void) | undefined;
  grouped?: boolean;
  grid?: boolean;
}): React.JSX.Element {
  const figure = (
    <MetricFigure grid={grid}>
      {amount === undefined || amount === null ? (
        value
      ) : (
        <RollingNumber value={amount} text={value} />
      )}
    </MetricFigure>
  );

  return (
    <MetricCard label={label} hint={hint} title={title} grouped={grouped} grid={grid}>
      {onRetry === undefined ? (
        figure
      ) : (
        <Inline gap={GAP.CONTROL}>
          {figure}
          <RetryButton name={label} onRetry={onRetry} />
        </Inline>
      )}
    </MetricCard>
  );
}

export function MetricCardSkeleton({
  grouped = false,
  grid = false,
  hint = true,
  children,
}: {
  grouped?: boolean;
  grid?: boolean;
  hint?: boolean;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <MetricFrame grouped={grouped} grid={grid}>
      <MetricLines
        grid={grid}
        label={<Skeleton width={SKELETON_LABEL_WIDTH} />}
        hint={hint ? <Skeleton width={SKELETON_HINT_WIDTH} /> : undefined}
      >
        {children ?? (
          <MetricFigure grid={grid}>
            <Skeleton width={SKELETON_VALUE_WIDTH} />
          </MetricFigure>
        )}
      </MetricLines>
    </MetricFrame>
  );
}

export const CARD_GAP = "gap-(--ui-space-8)";

const STAT_ROW = `flex flex-wrap ${CARD_GAP}`;

const STAT_CELL = "flex-1";

const STAT_PAIR = `flex flex-1 basis-88 flex-wrap ${CARD_GAP}`;

const STAT_STRIP = "overflow-clip rounded-(--ui-crd-radius)";

function StatStrip({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <TrayCard className={TRAY_UNPADDED}>
      <div className={STAT_STRIP}>{children}</div>
    </TrayCard>
  );
}

function StatGroup({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <StatStrip>
      <div className="flex flex-col gap-px @min-[720px]/admin-section:flex-row @min-[720px]/admin-section:flex-wrap">
        {children}
      </div>
    </StatStrip>
  );
}

const STAT_GRID = "grid grid-cols-1 gap-(--ui-space-12) @min-[520px]/stat-grid:grid-cols-2";

function StatGrid({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="@container/stat-grid">
      <div className={STAT_GRID}>{children}</div>
    </div>
  );
}

export interface StatSpec<T> {
  key: string;
  label: (data: T) => string;
  value: (data: T) => string;
  amount?: ((data: T) => number | null | undefined) | undefined;
  hint?: ((data: T) => React.ReactNode) | undefined;
  title?: ((data: T) => string) | undefined;
  retry?: ((data: T) => (() => void) | undefined) | undefined;
}

export const STAT_LAYOUT = {
  GROUP: "group",
  GRID: "grid",
  ROW: "row",
  PAIRS: "pairs",
} as const;

type StatLayout = (typeof STAT_LAYOUT)[keyof typeof STAT_LAYOUT];

function inPairs<T>(items: readonly T[]): T[][] {
  const pairs: T[][] = [];

  for (let at = 0; at < items.length; at += 2) pairs.push(items.slice(at, at + 2));

  return pairs;
}

export function StatCards<T>({
  layout,
  stats,
  data,
}: {
  layout: StatLayout;
  stats: readonly StatSpec<T>[];
  data: T | undefined;
}): React.JSX.Element {
  const grid = layout === STAT_LAYOUT.GRID;
  const grouped = layout === STAT_LAYOUT.GROUP || grid;

  const card = (stat: StatSpec<T>) =>
    data === undefined ? (
      <MetricCardSkeleton grouped={grouped} grid={grid} hint={stat.hint !== undefined} />
    ) : (
      <StatCard
        label={stat.label(data)}
        value={stat.value(data)}
        amount={stat.amount?.(data)}
        hint={stat.hint?.(data)}
        title={stat.title?.(data)}
        onRetry={stat.retry?.(data)}
        grouped={grouped}
        grid={grid}
      />
    );

  const cell = (stat: StatSpec<T>) => (
    <div key={stat.key} className={STAT_CELL}>
      {card(stat)}
    </div>
  );

  switch (layout) {
    case STAT_LAYOUT.GROUP:
      return (
        <StatGroup>
          {stats.map((stat) => (
            <Fragment key={stat.key}>{card(stat)}</Fragment>
          ))}
        </StatGroup>
      );
    case STAT_LAYOUT.GRID:
      return (
        <StatGrid>
          {stats.map((stat) => (
            <Fragment key={stat.key}>{card(stat)}</Fragment>
          ))}
        </StatGrid>
      );
    case STAT_LAYOUT.ROW:
      return <div className={STAT_ROW}>{stats.map(cell)}</div>;
    case STAT_LAYOUT.PAIRS:
      return (
        <div className={STAT_ROW}>
          {inPairs(stats).map((pair) => (
            <div key={pair[0]?.key} className={STAT_PAIR}>
              {pair.map(cell)}
            </div>
          ))}
        </div>
      );
  }
}

export function AdminSection({
  title,
  caption,
  action,
  anchor,
  children,
}: {
  title?: React.ReactNode;
  caption?: React.ReactNode;
  action?: React.ReactNode;
  anchor?: Readonly<Record<string, string>> | undefined;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="@container/admin-section">
      <SettingsSection
        title={title}
        caption={caption}
        action={action}
        anchor={anchor}
        frame={SETTINGS_SECTION_FRAME.NONE}
      >
        {children}
      </SettingsSection>
    </div>
  );
}
