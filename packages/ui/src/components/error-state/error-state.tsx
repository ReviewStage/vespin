import { VERB } from "@repo/features/words";
import { createContext, type ReactNode, useContext } from "react";
import { GLYPH } from "../../icons/glyph-registry.js";
import { AlertIcon, CloseIcon, RetryIcon } from "../../icons/lucide-glyphs.js";
import { isReported, type ReportedFailure, type Unreported } from "../../reported-failure.js";
import { ReplayUnmask } from "../../session-replay-marks.js";
import { BUTTON_VARIANT, Button, IconButton } from "../button/button.js";
import { EmptyState } from "../empty-state/empty-state.js";
import { FailureCopy } from "../failure-copy/failure-copy.js";
import { RetryButton } from "../retry-button/retry-button.js";
import { Tooltip } from "../tooltip/hint.js";

export const ERROR_STATE_PLACEMENT = {
  INLINE: "inline",
  ROWS: "rows",
  CENTERED: "centered",
  TOOLBAR: "toolbar",
} as const;

export type ErrorStatePlacement =
  (typeof ERROR_STATE_PLACEMENT)[keyof typeof ERROR_STATE_PLACEMENT];

export const ERROR_STATE_ELEMENT = {
  PARAGRAPH: "p",
  SPAN: "span",
} as const;

export type ErrorStateElement = (typeof ERROR_STATE_ELEMENT)[keyof typeof ERROR_STATE_ELEMENT];

/** When the failure happened: `NOW` lands as an alert; `PAST` is history (a transcript's), mounted as it scrolls into view, so it is never announced. */
export const ERROR_STATE_TIME = {
  NOW: "now",
  PAST: "past",
} as const;

export type ErrorStateTime = (typeof ERROR_STATE_TIME)[keyof typeof ERROR_STATE_TIME];

export interface ErrorStateRemedy {
  readonly label: string;
  readonly onClick: () => void;
}

interface LineActions {
  remedy?: ErrorStateRemedy | undefined;
  onRemove?: (() => void) | undefined;
  onDismiss?: (() => void) | undefined;
  /** A `@repo/ui` control after Try again, for a way on none of the others names. */
  also?: ReactNode;
  time?: ErrorStateTime | undefined;
  as?: ErrorStateElement | undefined;
}

type Placed =
  | (LineActions & {
      placement?: typeof ERROR_STATE_PLACEMENT.INLINE | typeof ERROR_STATE_PLACEMENT.ROWS;
      children: ReactNode;
    })
  | (LineActions & {
      placement: typeof ERROR_STATE_PLACEMENT.TOOLBAR;
      children: string;
    })
  | {
      placement: typeof ERROR_STATE_PLACEMENT.CENTERED;
      exit?: ErrorStateRemedy | undefined;
      children: ReactNode;
      remedy?: undefined;
      onRemove?: undefined;
      onDismiss?: undefined;
      also?: undefined;
      time?: undefined;
      as?: undefined;
    };

const LINE = {
  [ERROR_STATE_PLACEMENT.INLINE]: {
    line: "w-full m-0 flex-wrap items-start",
    words: "min-w-1/2 flex-[1_1_0] wrap-anywhere whitespace-pre-wrap",
    actions: "max-w-full flex-[0_1_auto] flex-wrap justify-end ms-auto",
  },
  [ERROR_STATE_PLACEMENT.ROWS]: {
    line: "w-auto mt-ui-4 mr-ui-4 mb-ui-4 ml-row-inset flex-wrap items-start",
    words: "min-w-1/2 flex-[1_1_0] wrap-anywhere whitespace-pre-wrap",
    actions: "max-w-full flex-[0_1_auto] flex-wrap justify-end ms-auto",
  },
  [ERROR_STATE_PLACEMENT.TOOLBAR]: {
    line: "w-auto m-0 flex-nowrap items-center",
    words: "min-w-0 flex-[0_1_auto] overflow-hidden whitespace-nowrap",
    actions: "max-w-full flex-none flex-nowrap justify-end ms-0",
  },
} as const satisfies Record<
  Exclude<ErrorStatePlacement, typeof ERROR_STATE_PLACEMENT.CENTERED>,
  { line: string; words: string; actions: string }
>;

const WORDS = {
  OFFLINE: "Available when you're back online.",
  REMOVE: "Remove",
  DISMISS: "Dismiss",
} as const;

function OfflineState(): React.JSX.Element {
  return (
    <EmptyState icon={<GLYPH.OFFLINE />}>
      <ReplayUnmask>{WORDS.OFFLINE}</ReplayUnmask>
    </EmptyState>
  );
}

export const ServiceReached = createContext(true);

export function ErrorState(
  props: {
    onRetry?: (() => void) | undefined;
    failure: ReportedFailure | Unreported;
  } & Placed,
): React.JSX.Element | null {
  const { remedy, onRemove, onDismiss, also, failure, children } = props;
  const reached = useContext(ServiceReached);
  const onRetry = reached ? props.onRetry : undefined;
  const Line = props.as ?? ERROR_STATE_ELEMENT.PARAGRAPH;
  const placement = props.placement ?? ERROR_STATE_PLACEMENT.INLINE;

  if (!reached && isReported(failure) && failure.saidByConnection === true) {
    return placement === ERROR_STATE_PLACEMENT.CENTERED ? <OfflineState /> : null;
  }

  if (placement === ERROR_STATE_PLACEMENT.CENTERED) {
    const again = onRetry === undefined ? undefined : { label: VERB.TRY_AGAIN, onClick: onRetry };

    return (
      <EmptyState
        icon={<AlertIcon />}
        alert
        action={again === undefined ? undefined : { ...again, icon: <RetryIcon />, turns: true }}
        secondary={props.placement === ERROR_STATE_PLACEMENT.CENTERED ? props.exit : undefined}
        beside={<FailureCopy failure={failure} />}
      >
        {children}
      </EmptyState>
    );
  }

  const look = LINE[placement];

  // Note that only a line with Try again is a size container, whose width folds it (`error-state.css`),
  // because a container's own words no longer size it: one in a row sized to its words would fall to nothing.
  const folds =
    onRetry !== undefined && placement !== ERROR_STATE_PLACEMENT.TOOLBAR
      ? " @container/ui-error-state"
      : "";

  return (
    <Line
      className={`ui-error-state box-border flex min-w-0 gap-icon-gap text-caption text-muted-foreground ${look.line}${folds}`}
      data-placement={placement}
      role={props.time === ERROR_STATE_TIME.PAST ? undefined : "alert"}
    >
      <span className="ui-error-state-glyph flex h-control flex-none items-center text-danger [&_svg]:size-control-icon">
        <AlertIcon />
      </span>
      <span
        className={`ui-error-state-words py-state-row-inset ${look.words}`}
        title={props.placement === ERROR_STATE_PLACEMENT.TOOLBAR ? props.children : undefined}
      >
        {children}
      </span>
      <span className={`ui-error-state-actions flex min-w-0 gap-control-gap ${look.actions}`}>
        {remedy === undefined ? null : (
          <Button variant={BUTTON_VARIANT.OUTLINE} onClick={remedy.onClick}>
            {remedy.label}
          </Button>
        )}
        {onRetry === undefined ? null : (
          <span className="ui-error-state-retry contents">
            <RetryButton onRetry={onRetry} />
          </span>
        )}
        {also}
        <FailureCopy failure={failure} />
        {onRemove === undefined ? null : (
          <Button variant={BUTTON_VARIANT.QUIET} onClick={onRemove}>
            {WORDS.REMOVE}
          </Button>
        )}
        {onDismiss === undefined ? null : (
          <Tooltip label={WORDS.DISMISS}>
            <IconButton icon={<CloseIcon />} label={WORDS.DISMISS} onClick={onDismiss} />
          </Tooltip>
        )}
      </span>
    </Line>
  );
}

export function RetryRowLabel({ failure }: { failure: string }): React.JSX.Element {
  return (
    <>
      <span role="alert">{failure}</span>{" "}
      <span className="ui-retry-row-label ml-ui-4 inline-flex items-baseline gap-icon-gap-compact font-emphasis">
        <RetryIcon />
        {VERB.TRY_AGAIN}
      </span>
    </>
  );
}
