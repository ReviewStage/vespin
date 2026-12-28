import {
  chipBase64,
  type RecordingComparison,
  sizeLabel,
  UPLOADING_WORDS,
} from "@repo/features/attachment-model";
import { DESCRIPTION_FILE_TYPE } from "@repo/features/description-attachment-wire";
import { groupRecordingMarks } from "@repo/features/recording-marks";
import type { RecordingMark as WireRecordingMark } from "@repo/features/recording-wire";
import { recordingHasSound } from "@repo/features/video-signature";
import { VERB } from "@repo/features/words";
import {
  ATTACHMENT_STATE,
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  type AttachmentState,
  AttachmentTitle,
  AttachmentTrigger,
  AudioPlayer,
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_PADDING,
  Card,
  cssCustomProperties,
  dataUrlMediaType,
  PICTURE_COMMENT_MARK_PLACE,
  PictureCommentCount,
  type PictureCommentMarkPlace,
  PictureStandIn,
  PictureTile,
  RECORDING_STEP_RAIL_VIEW,
  RecordingStepRail,
  recordingChapters,
  SPINNER_SIZE,
  SpinnerRing,
  useFailureDetails,
  VIDEO_PLAYER_SCRUBBER,
  VideoPlayer,
  type VideoPlayerHandle,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { PICTURE_STATE, type PictureState } from "@repo/ui/picture-read";
import { isReported, type ReportedFailure, type Unreported } from "@repo/ui/reported-failure";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type CSSProperties, useMemo, useRef, useState } from "react";
import { isAudioDataUrl, isVideoDataUrl } from "./media-data-url.js";
import { RecordingComparisonPlayer } from "./recording-comparison-player.js";
import { toUiRecordingMarks } from "./recording-marks.js";
import { FileTypeIcon } from "./tasks/file-type-icon.js";

export const PICTURE_BLOCK_CLASS = "picture-block my-block-gap block w-fit max-w-full";

export const PICTURE_FRAME_CLASS = "picture-frame w-fit max-w-full";

export const PICTURE_FIT = {
  DOCUMENT: "document",
  CHAT: "chat",
} as const;

export type PictureFit = (typeof PICTURE_FIT)[keyof typeof PICTURE_FIT];

export const PICTURE_IMAGE_CLASS =
  "picture-image block h-auto max-h-picture-most max-w-full object-contain";

const PICTURE_CHAT_IMAGE_CLASS =
  "picture-image block h-auto max-h-picture-chat-most max-w-full object-contain";

const PICTURE_FRAME_FIT_CLASS = {
  [PICTURE_FIT.DOCUMENT]: PICTURE_FRAME_CLASS,
  [PICTURE_FIT.CHAT]: "picture-frame w-fit max-w-picture-chat-wide",
} as const satisfies Record<PictureFit, string>;

export const PICTURE_PENDING_CLASS =
  "picture-pending grid aspect-screenshot w-picture-stand-in max-w-full cursor-default place-items-center";

const PICTURE_SIZED_CLASS = {
  [PICTURE_FIT.DOCUMENT]: "w-picture-box max-w-full aspect-picture-box",
  [PICTURE_FIT.CHAT]: "w-picture-chat-box max-w-full aspect-picture-box",
} as const satisfies Record<PictureFit, string>;

const PICTURE_UNSIZED_IMAGE_CLASS = {
  [PICTURE_FIT.DOCUMENT]: PICTURE_IMAGE_CLASS,
  [PICTURE_FIT.CHAT]: PICTURE_CHAT_IMAGE_CLASS,
} as const satisfies Record<PictureFit, string>;

function pictureImageClass(fit: PictureFit, sized: boolean): string {
  return sized
    ? `picture-image block h-auto ${PICTURE_SIZED_CLASS[fit]} object-contain`
    : PICTURE_UNSIZED_IMAGE_CLASS[fit];
}

function pictureSizedPendingClass(fit: PictureFit): string {
  return `picture-pending grid ${PICTURE_SIZED_CLASS[fit]} cursor-default place-items-center`;
}

export const OUTSIDE_GLYPH_CLASS = "mr-[0.25em] size-picture-glyph align-[-0.12em]";

const PICTURE_MISSING_CLASS =
  "picture-frame picture-missing w-picture-stand-in max-w-full cursor-default p-card-snug";

const PICTURE_CAPTION_CLASS =
  "picture-caption mt-item-gap block text-picture-caption text-muted-foreground";

const PICTURE_CAPTION_FIELD_CLASS = "picture-caption mt-item-gap block";

export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

export function knownPictureSize(
  width: number | null | undefined,
  height: number | null | undefined,
): PictureSize | undefined {
  if (width === undefined || width === null || height === undefined || height === null) {
    return undefined;
  }

  return width > 0 && height > 0 ? { width, height } : undefined;
}

function sizedStyle(size: PictureSize): CSSProperties {
  return cssCustomProperties({
    "--picture-box-width": `${size.width}px`,
    "--picture-box-ratio": `${size.width} / ${size.height}`,
  });
}

function PictureImage({
  url,
  alt,
  size,
  fit,
}: {
  url: string;
  alt: string;
  size: PictureSize | undefined;
  fit: PictureFit;
}): React.JSX.Element {
  return (
    <img
      className={pictureImageClass(fit, size !== undefined)}
      style={size === undefined ? undefined : sizedStyle(size)}
      src={url}
      alt={alt}
      decoding="async"
      draggable={false}
    />
  );
}

export function isPdfDataUrl(dataUrl: string): boolean {
  return dataUrlMediaType(dataUrl) === DESCRIPTION_FILE_TYPE.PDF;
}

function pdfIconName(name: string): string {
  return name.toLowerCase().endsWith(".pdf") ? name : `${name}.pdf`;
}

export function PdfFile({
  url,
  name,
  onOpen,
  state = ATTACHMENT_STATE.DONE,
  failure,
  reported,
  onRetry,
  onRemove,
}: {
  url: string;
  name: string;
  onOpen?: (() => void) | undefined;
  state?: AttachmentState;
  failure?: string | undefined;
  reported?: ReportedFailure | Unreported | undefined;
  onRetry?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
}): React.JSX.Element {
  const base64 = chipBase64({ name, mediaType: DESCRIPTION_FILE_TYPE.PDF, url });
  const uploading = state === ATTACHMENT_STATE.UPLOADING;
  const failed = state === ATTACHMENT_STATE.ERROR;
  useFailureDetails(failed && isReported(reported) ? reported : undefined);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture stands inside its paragraph's `p`, which holds no `ul`, so the chip's list is a span.
    <span className="picture-file flex" role="list" aria-label="Attached file">
      <Attachment render={<li />} state={state} className={failed ? "max-w-full" : undefined}>
        <AttachmentMedia>
          {uploading ? (
            <SpinnerRing size={SPINNER_SIZE.SMALL} />
          ) : failed ? (
            <GLYPH.FAILED />
          ) : (
            <FileTypeIcon name={pdfIconName(name)} />
          )}
        </AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>
            <ReplayPrivate>{name}</ReplayPrivate>
          </AttachmentTitle>
          <AttachmentDescription>
            {uploading ? UPLOADING_WORDS : failed ? failure : sizeLabel(base64)}
          </AttachmentDescription>
        </AttachmentContent>
        {onOpen === undefined || state !== ATTACHMENT_STATE.DONE ? null : (
          <AttachmentTrigger aria-label={`Open ${name}`} onClick={onOpen} />
        )}
        {onRetry === undefined && onRemove === undefined ? null : (
          <AttachmentActions>
            {onRetry === undefined ? null : (
              <AttachmentAction aria-label={`${VERB.TRY_AGAIN}: ${name}`} onClick={onRetry}>
                <GLYPH.RETRY />
              </AttachmentAction>
            )}
            {onRemove === undefined ? null : (
              <AttachmentAction aria-label={`Remove ${name}`} onClick={onRemove}>
                <GLYPH.CLOSE />
              </AttachmentAction>
            )}
          </AttachmentActions>
        )}
      </Attachment>
    </span>
  );
}

function InlineVideo({
  dataUrl,
  label,
  marks,
  counted,
  onExpand,
}: {
  dataUrl: string;
  label: string;
  marks: readonly WireRecordingMark[] | undefined;
  counted: (player: React.ReactNode) => React.JSX.Element;
  onExpand?: (() => void) | undefined;
}): React.JSX.Element {
  const uiMarks = useMemo(() => toUiRecordingMarks(marks), [marks]);
  const chapters = useMemo(() => recordingChapters(uiMarks), [uiMarks]);
  const groups = useMemo(() => groupRecordingMarks(uiMarks), [uiMarks]);
  const handle = useRef<VideoPlayerHandle>(null);
  const [timeMs, setTimeMs] = useState(0);

  if (uiMarks.length === 0) {
    return counted(
      <VideoPlayer
        hasSound={recordingHasSound}
        dataUrl={dataUrl}
        label={label}
        onExpand={onExpand}
      />,
    );
  }

  const seek = (nextMs: number) => {
    setTimeMs(nextMs);
    handle.current?.seek(nextMs);
  };

  const player = counted(
    <VideoPlayer
      hasSound={recordingHasSound}
      ref={handle}
      dataUrl={dataUrl}
      label={label}
      chapters={chapters.length > 0 ? chapters : undefined}
      scrubber={chapters.length > 0 ? VIDEO_PLAYER_SCRUBBER.SEGMENTED : undefined}
      onTimeChange={setTimeMs}
      onExpand={onExpand}
    />,
  );

  if (groups.every((group) => group.steps.length === 0)) return player;

  return (
    <span className="inline-flex max-w-full items-center gap-item-gap">
      {player}
      <ReplayPrivate>
        <RecordingStepRail
          groups={groups}
          currentTimeMs={timeMs}
          onSeek={seek}
          view={RECORDING_STEP_RAIL_VIEW.COLLAPSED}
          onExpand={onExpand}
        />
      </ReplayPrivate>
    </span>
  );
}

export function PictureBlock({
  ref,
  state,
  alt,
  caption,
  captionField,
  onOpen,
  pointerOpens = true,
  size,
  marks,
  comparison,
  fit = PICTURE_FIT.DOCUMENT,
  openComments = 0,
  unreadComments,
  onOpenComments,
}: {
  ref?: React.Ref<HTMLSpanElement> | undefined;
  state: PictureState;
  alt: string;
  size?: PictureSize | undefined;
  caption: string | undefined;
  captionField?: React.ReactNode;
  onOpen?: (() => void) | undefined;
  pointerOpens?: boolean | undefined;
  marks?: readonly WireRecordingMark[] | undefined;
  comparison?: RecordingComparison | undefined;
  fit?: PictureFit | undefined;
  openComments?: number | undefined;
  unreadComments?: boolean | undefined;
  onOpenComments?: (() => void) | undefined;
}): React.JSX.Element {
  const read =
    caption === undefined || caption === "" ? null : (
      <span className={PICTURE_CAPTION_CLASS}>
        <ReplayPrivate>{caption}</ReplayPrivate>
      </span>
    );

  const said =
    captionField === undefined || captionField === null ? (
      read
    ) : (
      <span className={PICTURE_CAPTION_FIELD_CLASS}>{captionField}</span>
    );

  const counted = (
    media: React.ReactNode,
    place: PictureCommentMarkPlace = PICTURE_COMMENT_MARK_PLACE.CORNER,
  ) => (
    <PictureCommentCount
      count={openComments}
      unread={unreadComments}
      place={place}
      onPress={
        onOpenComments === undefined
          ? undefined
          : (event) => {
              event.stopPropagation();
              onOpenComments();
            }
      }
    >
      {media}
    </PictureCommentCount>
  );

  if (state.kind === PICTURE_STATE.READY && isPdfDataUrl(state.url)) {
    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind} data-file="">
        <PdfFile url={state.url} name={alt === "" ? "PDF" : alt} onOpen={onOpen} />
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.READY && isVideoDataUrl(state.url)) {
    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind} data-video="">
        {comparison === undefined ? (
          <InlineVideo
            dataUrl={state.url}
            label={alt}
            marks={marks}
            counted={counted}
            onExpand={onOpen}
          />
        ) : (
          counted(
            <RecordingComparisonPlayer
              beforeDataUrl={comparison.beforeUrl}
              afterDataUrl={state.url}
              label={alt}
              beforeLabel={comparison.beforeLabel}
              afterLabel={comparison.afterLabel}
              beforeMarks={comparison.beforeMarks}
              afterMarks={marks}
              onExpand={onOpen}
            />,
          )
        )}
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.READY && isAudioDataUrl(state.url)) {
    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind} data-audio="">
        {counted(
          <AudioPlayer dataUrl={state.url} label={alt} onExpand={onOpen} />,
          PICTURE_COMMENT_MARK_PLACE.EDGE,
        )}
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.READY) {
    const framed = (
      <Card
        as={CARD_ELEMENT.SPAN}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.FLUSH}
        className={PICTURE_FRAME_FIT_CLASS[fit]}
      >
        <PictureImage url={state.url} alt={alt} size={size} fit={fit} />
      </Card>
    );

    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind}>
        {counted(
          onOpen === undefined ? (
            framed
          ) : (
            <PictureTile
              name={alt}
              pointerOpens={pointerOpens}
              onOpen={(event) => {
                event.stopPropagation();
                onOpen();
              }}
            >
              {framed}
            </PictureTile>
          ),
        )}
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.READING) {
    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind}>
        <Card
          as={CARD_ELEMENT.SPAN}
          corner={CARD_CORNER.CONTROL}
          padding={CARD_PADDING.FLUSH}
          className={`picture-frame ${size === undefined ? PICTURE_PENDING_CLASS : pictureSizedPendingClass(fit)}`}
          style={size === undefined ? undefined : sizedStyle(size)}
        >
          <PictureStandIn state={PICTURE_STATE.READING} words={alt} />
        </Card>
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.FAILED) {
    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind}>
        <Card
          as={CARD_ELEMENT.SPAN}
          corner={CARD_CORNER.CONTROL}
          padding={CARD_PADDING.FLUSH}
          className={`picture-frame ${PICTURE_PENDING_CLASS}`}
        >
          <PictureStandIn
            state={PICTURE_STATE.FAILED}
            words={alt}
            onRetry={state.retry}
            failure={state.failure}
          />
        </Card>
        {said}
      </span>
    );
  }

  return (
    <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind}>
      <Card
        as={CARD_ELEMENT.SPAN}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.NONE}
        dashed
        className={PICTURE_MISSING_CLASS}
      >
        <PictureStandIn state={PICTURE_STATE.MISSING} words={alt} />
      </Card>
      {said}
    </span>
  );
}
