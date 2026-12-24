import type { ReactNode } from "react";
import { TREND_DIRECTION, type TrendDirection } from "../../admin-format.js";
import { cssCustomProperties } from "../../css.js";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChangesIcon,
  MinimizeIcon,
} from "../../icons/lucide-glyphs.js";
import { CARD_PADDING, Card } from "../card/card.js";
import { RetryButton } from "../retry-button/retry-button.js";
import { Skeleton } from "../skeleton/skeleton.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export const CHANGE_TONE = {
  NEUTRAL: "neutral",
  POSITIVE: "positive",
  NEGATIVE: "negative",
} as const;

export type ChangeTone = (typeof CHANGE_TONE)[keyof typeof CHANGE_TONE];

export interface MetricDelta {
  readonly amount?: string | undefined;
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

const TITLE = "What's changed";

const DIRECTION_ICON = {
  [TREND_DIRECTION.UP]: <ArrowUpIcon />,
  [TREND_DIRECTION.DOWN]: <ArrowDownIcon />,
  [TREND_DIRECTION.FLAT]: <MinimizeIcon />,
} as const satisfies Record<TrendDirection, ReactNode>;

const PENDING_NOTE_WIDTH = "60%";
const PENDING_CHANGE_WIDTH = "80%";

function changeWords({ value, prior, delta }: MetricChange): string {
  if (prior === undefined || delta === undefined) return value;

  if (delta.direction === TREND_DIRECTION.FLAT) return `Flat at ${value}`;
  const way = delta.direction === TREND_DIRECTION.UP ? "Up" : "Down";
  const amount = delta.amount === undefined ? "" : ` ${delta.amount}`;

  return `${way}${amount} to ${value} from ${prior}`;
}

function SummaryFrame({
  comparison,
  children,
}: {
  comparison: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="ui-change-summary">
      <div className="ui-change-head">
        <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL} className="ui-change-title">
          <ChangesIcon />
          {TITLE}
        </Text>
        <Text
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.CAPTION}
          tone={TEXT_TONE.MUTED}
          className="ui-change-period"
        >
          {comparison}
        </Text>
      </div>
      <Card padding={CARD_PADDING.FLUSH}>
        <dl className="ui-change-rows">{children}</dl>
      </Card>
    </div>
  );
}

function SummaryRow({
  index,
  label,
  title,
  note,
  children,
}: {
  index: number;
  label: string;
  title: string | undefined;
  note: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      className="ui-change-row"
      title={title}
      style={cssCustomProperties({ "--ui-change-row-index": index })}
    >
      <dt className="ui-change-label">
        <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.LABEL}>
          {label}
        </Text>
        {note === undefined ? null : (
          <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
            {note}
          </Text>
        )}
      </dt>
      <dd className="ui-change-figures">{children}</dd>
    </div>
  );
}

function ChangeTrend({
  tone,
  children,
}: {
  tone: ChangeTone;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <span className="ui-change-trend" data-tone={tone} aria-hidden="true">
      {children}
    </span>
  );
}

function ChangeFigures({ change }: { change: MetricChange }): React.JSX.Element {
  const { label, delta, onRetry } = change;

  return (
    <>
      <ChangeTrend tone={delta?.tone ?? CHANGE_TONE.NEUTRAL}>
        {DIRECTION_ICON[delta?.direction ?? TREND_DIRECTION.FLAT]}
      </ChangeTrend>
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.LABEL}
        tone={TEXT_TONE.MUTED}
        className="ui-change-words"
      >
        {changeWords(change)}
      </Text>
      {onRetry === undefined ? null : <RetryButton name={label} onRetry={onRetry} />}
    </>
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
      {changes.map((change, index) => (
        <SummaryRow
          key={change.key}
          index={index}
          label={change.label}
          title={change.title}
          note={change.note}
        >
          <ChangeFigures change={change} />
        </SummaryRow>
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
      {metrics.map(({ key, label, title, noted }, index) => (
        <SummaryRow
          key={key}
          index={index}
          label={label}
          title={title}
          note={noted ? <Skeleton width={PENDING_NOTE_WIDTH} /> : undefined}
        >
          <ChangeTrend tone={CHANGE_TONE.NEUTRAL} />
          <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.LABEL} className="ui-change-skeleton">
            <Skeleton width={PENDING_CHANGE_WIDTH} />
          </Text>
        </SummaryRow>
      ))}
    </SummaryFrame>
  );
}
