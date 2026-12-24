import { VERB } from "@repo/features/words";
import { type ReactNode, useState } from "react";
import { AlertIcon, CheckIcon, RemoveIcon, RetryIcon } from "../../icons/lucide-glyphs.js";
import { isReported, type ReportedFailure, type Unreported } from "../../reported-failure.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import {
  PICTURE_COMMENT_MARK_PLACE,
  PictureCommentMark,
} from "../corner-count/picture-comment-mark.js";
import { useFailureDetails } from "../failure-copy/failure-copy.js";
import { FILE_TEXT_EXTENT, FileText } from "../file-text/file-text.js";
import { HoverCard, HoverCardHead } from "../hover-card/hover-card.js";
import { ClippedLine, ONE_LINE_ELEMENT, ONE_LINE_END } from "../one-line/clipped-line.js";
import { SPINNER_MEANS, SPINNER_SIZE, Spinner, SpinnerRing } from "../spinner/spinner.js";
import { Tooltip } from "../tooltip/hint.js";
import {
  UPLOAD_COVER_SIZE,
  UPLOAD_COVER_STATE,
  UploadCover,
} from "../upload-cover/upload-cover.js";
import { UPLOAD_METER_PLACE, UploadMeter } from "../upload-cover/upload-meter.js";

export const ATTACHMENT_CHIP_STATE = {
  READY: "ready",
  LOADING: "loading",
  UPLOADING: "uploading",
  FAILED: "failed",
} as const;

export type AttachmentChipState =
  (typeof ATTACHMENT_CHIP_STATE)[keyof typeof ATTACHMENT_CHIP_STATE];

export const ATTACHMENT_CHIP_HOVER = {
  CARD: "card",
  NONE: "none",
} as const;

export type AttachmentChipHover =
  (typeof ATTACHMENT_CHIP_HOVER)[keyof typeof ATTACHMENT_CHIP_HOVER];

const CHIP =
  "ui-attachment-chip group/attachment-chip relative flex h-attachment-chip max-w-attachment-chip-max rounded-ui-8 border border-border bg-surface transition-[border-color] duration-(--ui-duration-hover) ease-motion-exit [@media(hover:hover)]:has-[button.ui-attachment-chip-face:hover]:border-border-strong data-[image=true]:not-data-[picture=true]:w-attachment-chip-thumb";

const FACE =
  "ui-attachment-chip-face m-0 flex min-w-0 flex-[1_1_auto] items-center gap-ui-8 rounded-attachment-chip-face border-0 bg-transparent py-0 pr-ui-12 pl-attachment-chip-lead text-left text-muted-foreground [font-family:inherit] [font-style:inherit] [font-weight:inherit] leading-[inherit] text-caption-inline transition-[background-color] duration-(--ui-duration-hover) ease-motion-exit [&>svg]:size-icon-16 [&>svg]:flex-none group-data-[image=true]/attachment-chip:justify-center group-data-[image=true]/attachment-chip:p-0";

const FACE_PRESS = "group/attachment-face cursor-press hover:bg-fill-strong";

const REMOVE =
  "ui-attachment-chip-remove absolute -top-attachment-chip-remove-out -right-attachment-chip-remove-out m-0 flex size-attachment-chip-remove items-center justify-center rounded-ui-full border-3 border-transparent bg-background bg-clip-padding p-0 text-muted-foreground shadow-attachment-chip-disc transition-[color] duration-(--ui-duration-hover) ease-motion-exit focus-visible:outline-offset-[calc(-1*var(--ui-focus-ring-width))] hover:not-disabled:text-foreground disabled:opacity-disabled [&_svg]:size-ui-8";

const LANDED =
  "ui-attachment-chip-landed pointer-events-none absolute -right-ui-6 -bottom-ui-6 flex size-ui-16 items-center justify-center rounded-ui-full bg-background text-complete shadow-attachment-chip-disc [&_svg]:size-attachment-chip-check [&_svg]:text-inherit";

function ChipFace({
  state,
  name,
  image,
  icon,
  detail,
  failure,
  retries,
}: {
  state: AttachmentChipState;
  name: string;
  image: string | undefined;
  icon: ReactNode;
  detail: string | undefined;
  failure: string | undefined;
  retries: boolean;
}): React.JSX.Element {
  if (state === ATTACHMENT_CHIP_STATE.LOADING) {
    return (
      <Spinner
        label={`Loading ${name}`}
        size={SPINNER_SIZE.INLINE}
        means={SPINNER_MEANS.PROGRESS}
      />
    );
  }

  const uploading = state === ATTACHMENT_CHIP_STATE.UPLOADING;
  const drawn = state === ATTACHMENT_CHIP_STATE.READY || uploading || retries;

  if (drawn && image !== undefined) {
    const picture = (
      <img
        className="block h-full w-auto min-w-attachment-chip-picture-min max-w-attachment-chip-picture-max rounded-attachment-chip-face object-cover transition-[filter] duration-(--ui-duration-hover) ease-motion-exit group-hover/attachment-face:brightness-112"
        src={image}
        alt={name}
      />
    );

    if (state === ATTACHMENT_CHIP_STATE.READY) return picture;

    return (
      <span className="relative block h-full rounded-attachment-chip-face">
        {picture}
        <UploadCover
          size={UPLOAD_COVER_SIZE.CHIP}
          state={uploading ? UPLOAD_COVER_STATE.UPLOADING : UPLOAD_COVER_STATE.FAILED}
        />
      </span>
    );
  }

  if (uploading || retries) {
    return (
      <>
        {uploading ? (
          <span className="inline-flex size-icon-16 flex-none" aria-hidden="true">
            <SpinnerRing />
          </span>
        ) : (
          <span
            className="inline-flex flex-none text-danger [&>svg]:size-icon-16"
            aria-hidden="true"
          >
            <AlertIcon />
          </span>
        )}
        <ClippedLine
          className="ui-attachment-chip-name overflow-hidden whitespace-nowrap text-foreground"
          as={ONE_LINE_ELEMENT.SPAN}
          end={ONE_LINE_END.ELLIPSIS}
          words={name}
        >
          <ReplayPrivate>{name}</ReplayPrivate>
        </ClippedLine>
        {uploading ? (
          detail === undefined ? null : (
            <span className="ui-attachment-chip-detail flex-none">{detail}</span>
          )
        ) : (
          <span className="ui-attachment-chip-retry inline-flex flex-none items-center gap-icon-gap-compact font-emphasis text-foreground [&>svg]:size-caption-glyph">
            <RetryIcon />
            {VERB.TRY_AGAIN}
          </span>
        )}
      </>
    );
  }

  const words = state === ATTACHMENT_CHIP_STATE.FAILED ? failure : name;

  return (
    <>
      {icon}
      {words === undefined ? null : (
        <ClippedLine
          className="ui-attachment-chip-name overflow-hidden whitespace-nowrap text-foreground"
          as={ONE_LINE_ELEMENT.SPAN}
          end={ONE_LINE_END.ELLIPSIS}
          words={words}
        >
          <ReplayPrivate>{words}</ReplayPrivate>
        </ClippedLine>
      )}
      {detail === undefined ? null : (
        <span className="ui-attachment-chip-detail flex-none">{detail}</span>
      )}
    </>
  );
}

function useLanded(state: AttachmentChipState): boolean {
  const [was, setWas] = useState(state);
  const [landed, setLanded] = useState(false);

  if (state !== was) {
    setWas(state);
    setLanded(was === ATTACHMENT_CHIP_STATE.UPLOADING && state === ATTACHMENT_CHIP_STATE.READY);
  }

  return landed;
}

export function AttachmentChip({
  name,
  image,
  icon,
  detail,
  onOpen,
  onRemove,
  removeDisabled,
  state = ATTACHMENT_CHIP_STATE.READY,
  failure,
  onRetry,
  reported,
  lands = true,
  peek,
  hover = ATTACHMENT_CHIP_HOVER.CARD,
  openComments = 0,
  unreadComments,
  onOpenComments,
}: {
  name: string;
  image?: string | undefined;
  icon?: ReactNode;
  detail?: string | undefined;
  onOpen?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
  removeDisabled?: boolean | undefined;
  state?: AttachmentChipState;
  failure?: string | undefined;
  onRetry?: (() => void) | undefined;
  reported?: ReportedFailure | Unreported | undefined;
  lands?: boolean | undefined;
  peek?: string | undefined;
  hover?: AttachmentChipHover;
  openComments?: number | undefined;
  unreadComments?: boolean | undefined;
  onOpenComments?: (() => void) | undefined;
}): React.JSX.Element {
  const ready = state === ATTACHMENT_CHIP_STATE.READY;
  const uploading = state === ATTACHMENT_CHIP_STATE.UPLOADING;
  const retries = state === ATTACHMENT_CHIP_STATE.FAILED && onRetry !== undefined;
  const landed = useLanded(state);
  useFailureDetails(retries && isReported(reported) ? reported : undefined);

  const face = (
    <ChipFace
      state={state}
      name={name}
      image={image}
      icon={icon}
      detail={detail}
      failure={failure}
      retries={retries}
    />
  );

  const picture = (ready || uploading || retries) && image !== undefined;

  const thumbnail =
    picture ||
    state === ATTACHMENT_CHIP_STATE.LOADING ||
    (state === ATTACHMENT_CHIP_STATE.FAILED &&
      !retries &&
      failure === undefined &&
      detail === undefined);

  const glyph =
    image === undefined ? icon : <img className="rounded-ui-6 object-cover" src={image} alt="" />;

  const card = ready ? (
    <HoverCard data-attachment-card="">
      <HoverCardHead glyph={glyph} name={name} sub={detail} />
      {peek === undefined ? null : (
        <FileText text={peek} label={name} extent={FILE_TEXT_EXTENT.PEEK} />
      )}
    </HoverCard>
  ) : undefined;

  const chip = (
    <li
      className={CHIP}
      data-image={thumbnail ? "true" : undefined}
      data-picture={picture ? "true" : undefined}
      data-removable={onRemove === undefined ? undefined : "true"}
      data-state={state}
    >
      {retries ? (
        <button
          type="button"
          className={`${FACE} ${FACE_PRESS}`}
          aria-label={`${VERB.TRY_AGAIN}: ${name}`}
          onClick={onRetry}
        >
          {face}
        </button>
      ) : onOpen === undefined || !ready ? (
        <span className={FACE}>{face}</span>
      ) : (
        <button
          type="button"
          className={`${FACE} ${FACE_PRESS}`}
          aria-label={`Open ${name}`}
          onClick={onOpen}
        >
          {face}
        </button>
      )}
      {uploading ? <UploadMeter name={name} place={UPLOAD_METER_PLACE.CHIP} /> : null}
      {ready ? (
        <PictureCommentMark
          count={openComments}
          unread={unreadComments}
          place={PICTURE_COMMENT_MARK_PLACE.EDGE}
          onPress={onOpenComments}
        />
      ) : null}
      {landed && lands ? (
        <span className={LANDED} aria-hidden="true">
          <CheckIcon />
        </span>
      ) : null}
      {onRemove === undefined ? null : (
        <button
          type="button"
          className={REMOVE}
          aria-label={`Remove ${name}`}
          disabled={removeDisabled === true}
          onClick={onRemove}
        >
          <RemoveIcon />
        </button>
      )}
    </li>
  );

  if (retries) return <Tooltip label={failure ?? name}>{chip}</Tooltip>;

  return hover === ATTACHMENT_CHIP_HOVER.NONE ? (
    chip
  ) : (
    <Tooltip label={name} card={card}>
      {chip}
    </Tooltip>
  );
}
