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
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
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
  also?: ReactNode;
  time?: ErrorStateTime | undefined;
  as?: ErrorStateElement | undefined;
}

type Words = { title: string; children?: ReactNode } | { title?: undefined; children: ReactNode };

type Placed =
  | (LineActions &
      Words & {
        placement?: typeof ERROR_STATE_PLACEMENT.INLINE | typeof ERROR_STATE_PLACEMENT.ROWS;
      })
  | (LineActions & {
      placement: typeof ERROR_STATE_PLACEMENT.TOOLBAR;
      title?: undefined;
      children: string;
    })
  | (Words & {
      placement: typeof ERROR_STATE_PLACEMENT.CENTERED;
      exit?: ErrorStateRemedy | undefined;
      remedy?: undefined;
      onRemove?: undefined;
      onDismiss?: undefined;
      also?: undefined;
      time?: undefined;
      as?: undefined;
    });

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
  const { remedy, onRemove, onDismiss, also, failure, title, children } = props;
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
        title={title}
      >
        {children}
      </EmptyState>
    );
  }

  const look = LINE[placement];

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
        {title === undefined ? (
          children
        ) : (
          <>
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.LABEL} className="block">
              {title}
            </Text>
            {children === undefined ? null : (
              <Text
                as={TEXT_ELEMENT.SPAN}
                variant={TEXT_VARIANT.CAPTION}
                tone={TEXT_TONE.MUTED}
                className="block"
              >
                {children}
              </Text>
            )}
          </>
        )}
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
