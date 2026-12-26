import type { ReactNode } from "react";
import { TRY_AGAIN } from "../../action-words.js";
import { AlertIcon, RetryIcon } from "../../icons/lucide-glyphs.js";
import type { ReportedFailure, Unreported } from "../../reported-failure.js";
import { BUTTON_VARIANT, Button } from "../button/button.js";
import {
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
} from "../card/card.js";
import { FailureCopy } from "../failure-copy/failure-copy.js";
import { RetryButton } from "../retry-button/retry-button.js";
import {
  SPINNER_INK,
  SPINNER_MEANS,
  SPINNER_SIZE,
  Spinner,
  SpinnerRing,
} from "../spinner/spinner.js";
import { UPLOAD_METER_PLACE, UploadMeter } from "./upload-meter.js";

export const UPLOAD_COVER_STATE = {
  UPLOADING: "uploading",
  FAILED: "failed",
} as const;

export type UploadCoverState = (typeof UPLOAD_COVER_STATE)[keyof typeof UPLOAD_COVER_STATE];

export const UPLOAD_COVER_SIZE = {
  BLOCK: "block",
  CHIP: "chip",
} as const;

export type UploadCoverSize = (typeof UPLOAD_COVER_SIZE)[keyof typeof UPLOAD_COVER_SIZE];

const WORDS = {
  REMOVE: "Remove",
} as const;

const COVER =
  "ui-upload-cover pointer-events-none absolute inset-0 flex flex-col items-center justify-center rounded-held bg-veil text-on-veil";

const BLOCK_FAILED = "p-ui-12";

const FAILED_CARD =
  "ui-upload-cover-card pointer-events-auto flex max-w-full flex-col items-center gap-ui-6 px-ui-12 pt-ui-8 pb-ui-4 text-center text-popover-foreground";

const FAILED_WORDS =
  "ui-upload-cover-words m-0 flex max-w-full items-start gap-icon-gap text-caption [&>svg]:mt-ui-2 [&>svg]:size-control-icon [&>svg]:flex-none [&>svg]:text-danger";

const ACTIONS = "ui-upload-cover-actions flex flex-wrap justify-center gap-ui-4";

const CHIP_GLYPH = "inline-flex size-spinner-small [&_svg]:size-full";

function BlockFailure({
  name,
  failure,
  words,
  onRetry,
  onRemove,
}: {
  name: string;
  failure: ReportedFailure | Unreported;
  words: ReactNode;
  onRetry: (() => void) | undefined;
  onRemove: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <span className={`${COVER} ${BLOCK_FAILED}`} data-state={UPLOAD_COVER_STATE.FAILED}>
      <Card
        as={CARD_ELEMENT.SPAN}
        look={CARD_LOOK.RAISED}
        corner={CARD_CORNER.MENU}
        padding={CARD_PADDING.NONE}
        shadow={CARD_SHADOW.MENU}
        className={FAILED_CARD}
      >
        <span className={FAILED_WORDS} role="alert">
          <AlertIcon />
          <span>{words}</span>
        </span>
        <span className={ACTIONS}>
          {onRetry === undefined ? null : (
            <RetryButton name={`${TRY_AGAIN}: ${name}`} onRetry={onRetry} />
          )}
          <FailureCopy failure={failure} />
          {onRemove === undefined ? null : (
            <Button variant={BUTTON_VARIANT.QUIET} label={`Remove ${name}`} onClick={onRemove}>
              {WORDS.REMOVE}
            </Button>
          )}
        </span>
      </Card>
    </span>
  );
}

export function UploadCover(
  props:
    | {
        size: typeof UPLOAD_COVER_SIZE.BLOCK;
        state: typeof UPLOAD_COVER_STATE.UPLOADING;
        name: string;
        progress?: number | undefined;
      }
    | {
        size: typeof UPLOAD_COVER_SIZE.BLOCK;
        state: typeof UPLOAD_COVER_STATE.FAILED;
        name: string;
        failure: ReportedFailure | Unreported;
        children: ReactNode;
        onRetry?: (() => void) | undefined;
        onRemove?: (() => void) | undefined;
      }
    | {
        size: typeof UPLOAD_COVER_SIZE.CHIP;
        state: UploadCoverState;
      },
): React.JSX.Element {
  if (props.size === UPLOAD_COVER_SIZE.BLOCK && props.state === UPLOAD_COVER_STATE.FAILED) {
    return (
      <BlockFailure
        name={props.name}
        failure={props.failure}
        words={props.children}
        onRetry={props.onRetry}
        onRemove={props.onRemove}
      />
    );
  }

  if (props.size === UPLOAD_COVER_SIZE.BLOCK) {
    return (
      <span className={COVER} data-state={UPLOAD_COVER_STATE.UPLOADING}>
        <Spinner
          label={`Uploading ${props.name}`}
          means={SPINNER_MEANS.PROGRESS}
          size={SPINNER_SIZE.REGION}
          ink={SPINNER_INK.ON_VEIL}
        />
        <UploadMeter name={props.name} progress={props.progress} place={UPLOAD_METER_PLACE.BLOCK} />
      </span>
    );
  }

  return (
    <span className={COVER} data-state={props.state} aria-hidden="true">
      <span className={CHIP_GLYPH}>
        {props.state === UPLOAD_COVER_STATE.FAILED ? <RetryIcon /> : <SpinnerRing />}
      </span>
    </span>
  );
}
