import type { ReactNode } from "react";
import { TREND_DIRECTION, type TrendDirection } from "../../admin-format.js";
import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon } from "../../icons/lucide-glyphs.js";
import { STATUS_TONE, type StatusTone } from "../../status-tone.js";
import { Badge } from "../badge/badge.js";
import { CARD_PADDING, Card } from "../card/card.js";
import { RetryButton } from "../retry-button/retry-button.js";
import { Skeleton } from "../skeleton/skeleton.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";

export const CHANGE_TONE = {
  NEUTRAL: "neutral",
  POSITIVE: "positive",
  NEGATIVE: "negative",
} as const;

export type ChangeTone = (typeof CHANGE_TONE)[keyof typeof CHANGE_TONE];

export interface MetricDelta {
  readonly words: string;
  readonly direction: TrendDirection;
  readonly tone: ChangeTone;
}

interface MetricHead {
  readonly key: string;
  readonly label: string;
  readonly title?: string | undefined;
}

export interface MetricChange extends MetricHead {
  readonly value: string;
  readonly prior?: string | undefined;
  readonly delta?: MetricDelta | undefined;
  readonly note?: string | undefined;
  readonly onRetry?: (() => void) | undefined;
}

export interface PendingMetric extends MetricHead {
  readonly noted: boolean;
}

const BADGE_TONE = {
  [CHANGE_TONE.NEUTRAL]: STATUS_TONE.NEUTRAL,
  [CHANGE_TONE.POSITIVE]: STATUS_TONE.COMPLETE,
  [CHANGE_TONE.NEGATIVE]: STATUS_TONE.DANGER,
} as const satisfies Record<ChangeTone, StatusTone>;

const DIRECTION_ICON = {
  [TREND_DIRECTION.UP]: <ArrowUpIcon />,
  [TREND_DIRECTION.DOWN]: <ArrowDownIcon />,
  [TREND_DIRECTION.FLAT]: undefined,
} as const satisfies Record<TrendDirection, ReactNode>;

const PENDING_NOTE_WIDTH = "60%";

export function DeltaBadge({ delta }: { delta: MetricDelta }): React.JSX.Element {
  return (
    <Badge tone={BADGE_TONE[delta.tone]} icon={DIRECTION_ICON[delta.direction]}>
      {delta.words}
    </Badge>
  );
}

function SummaryFrame({
  comparison,
  children,
}: {
  comparison: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card padding={CARD_PADDING.FLUSH}>
      <div className="ui-change-summary">
        <Text
          variant={TEXT_VARIANT.CAPTION}
          tone={TEXT_TONE.MUTED}
          className="ui-change-summary-comparison"
        >
          {comparison}
        </Text>
        <dl className="ui-change-rows">{children}</dl>
      </div>
    </Card>
  );
}

function RowLabel({ label, note }: { label: string; note?: ReactNode }): React.JSX.Element {
  return (
    <dt className="ui-change-label">
      <Text as={TEXT_ELEMENT.DIV}>{label}</Text>
      {note === undefined ? null : (
        <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
          {note}
        </Text>
      )}
    </dt>
  );
}

function RowFrame({
  title,
  children,
}: {
  title: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-change-row" title={title}>
      {children}
    </div>
  );
}

function ChangeRow({ change }: { change: MetricChange }): React.JSX.Element {
  const { label, title, value, prior, delta, note, onRetry } = change;

  return (
    <RowFrame title={title}>
      <RowLabel label={label} note={note} />
      <dd className="ui-change-figures">
        {prior === undefined ? null : (
          <>
            <Text as={TEXT_ELEMENT.SPAN} tone={TEXT_TONE.MUTED} className="ui-change-prior">
              {prior}
            </Text>
            <span className="ui-change-arrow">
              <ArrowRightIcon />
              <VisuallyHidden> to </VisuallyHidden>
            </span>
          </>
        )}
        <Text as={TEXT_ELEMENT.SPAN} className="ui-change-value font-ui-medium">
          {value}
        </Text>
      </dd>
      {delta === undefined && onRetry === undefined ? null : (
        <dd className="ui-change-delta">
          {onRetry === undefined ? null : <RetryButton name={label} onRetry={onRetry} />}
          {delta === undefined ? null : <DeltaBadge delta={delta} />}
        </dd>
      )}
    </RowFrame>
  );
}

export function ChangeSummary({
  comparison,
  changes,
}: {
  comparison: string;
  changes: readonly MetricChange[];
}): React.JSX.Element {
  return (
    <SummaryFrame comparison={comparison}>
      {changes.map((change) => (
        <ChangeRow key={change.key} change={change} />
      ))}
    </SummaryFrame>
  );
}

export function ChangeSummarySkeleton({
  comparison,
  metrics,
}: {
  comparison: string;
  metrics: readonly PendingMetric[];
}): React.JSX.Element {
  return (
    <SummaryFrame comparison={comparison}>
      {metrics.map(({ key, label, title, noted }) => (
        <RowFrame key={key} title={title}>
          <RowLabel
            label={label}
            note={noted ? <Skeleton width={PENDING_NOTE_WIDTH} /> : undefined}
          />
          <dd className="ui-change-skeleton">
            <Text as={TEXT_ELEMENT.DIV}>
              <Skeleton />
            </Text>
          </dd>
        </RowFrame>
      ))}
    </SummaryFrame>
  );
}
