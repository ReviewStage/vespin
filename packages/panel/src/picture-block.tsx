import { chipBase64, sizeLabel } from "@repo/features/attachment-model";
import { DESCRIPTION_FILE_TYPE } from "@repo/features/description-attachment-wire";
import {
  ATTACHMENT_CHIP_HOVER,
  ATTACHMENT_CHIP_STATE,
  AttachmentChip,
  type AttachmentChipState,
  AudioPlayer,
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_PADDING,
  Card,
  cssCustomProperties,
  dataUrlMediaType,
  isAudioDataUrl,
  isVideoDataUrl,
  PictureStandIn,
  PictureTile,
  VideoPlayer,
} from "@repo/ui";
import { PICTURE_STATE, type PictureState } from "@repo/ui/picture-read";
import type { ReportedFailure, Unreported } from "@repo/ui/reported-failure";
import type { CSSProperties, ReactNode } from "react";
import { FileTypeIcon } from "./tasks/file-type-icon.js";

export const PICTURE_BLOCK_CLASS = "picture-block my-block-gap block w-fit max-w-full";

export const PICTURE_FRAME_CLASS = "picture-frame w-fit max-w-full";

export const PICTURE_IMAGE_CLASS =
  "picture-image block h-auto max-h-picture-most max-w-full object-contain";

export const PICTURE_PENDING_CLASS =
  "picture-pending grid aspect-screenshot w-picture-stand-in max-w-full cursor-default place-items-center";

const PICTURE_SIZED_CLASS = "w-picture-box max-w-full aspect-picture-box";

const PICTURE_SIZED_IMAGE_CLASS = `picture-image block h-auto ${PICTURE_SIZED_CLASS} object-contain`;

const PICTURE_SIZED_PENDING_CLASS = {
  [PICTURE_STATE.READING]: `picture-pending grid ${PICTURE_SIZED_CLASS} cursor-default place-items-center`,
  [PICTURE_STATE.FAILED]: `picture-pending grid ${PICTURE_SIZED_CLASS} min-h-picture-failed-h min-w-picture-failed-w cursor-default place-items-center`,
} as const;

type PendingState = keyof typeof PICTURE_SIZED_PENDING_CLASS;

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
}: {
  url: string;
  alt: string;
  size: PictureSize | undefined;
}): React.JSX.Element {
  return (
    <img
      className={size === undefined ? PICTURE_IMAGE_CLASS : PICTURE_SIZED_IMAGE_CLASS}
      style={size === undefined ? undefined : sizedStyle(size)}
      src={url}
      alt={alt}
      decoding="async"
      draggable={false}
    />
  );
}

function PendingFrame({
  size,
  state,
  children,
}: {
  size: PictureSize | undefined;
  state: PendingState;
  children: ReactNode;
}): React.JSX.Element {
  if (size === undefined) {
    return (
      <Card
        as={CARD_ELEMENT.SPAN}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.FLUSH}
        className={`picture-frame ${PICTURE_PENDING_CLASS}`}
      >
        {children}
      </Card>
    );
  }

  return (
    <Card
      as={CARD_ELEMENT.SPAN}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.FLUSH}
      className={PICTURE_FRAME_CLASS}
    >
      <span className={PICTURE_SIZED_PENDING_CLASS[state]} style={sizedStyle(size)}>
        {children}
      </span>
    </Card>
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
  state = ATTACHMENT_CHIP_STATE.READY,
  failure,
  reported,
  onRetry,
  onRemove,
}: {
  url: string;
  name: string;
  onOpen?: (() => void) | undefined;
  state?: AttachmentChipState;
  failure?: string | undefined;
  reported?: ReportedFailure | Unreported | undefined;
  onRetry?: (() => void) | undefined;
  onRemove?: (() => void) | undefined;
}): React.JSX.Element {
  const base64 = chipBase64({ name, mediaType: DESCRIPTION_FILE_TYPE.PDF, url });

  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture stands inside its paragraph's `p`, which holds no `ul`, so the chip's list is a span.
    <span className="picture-file flex" role="list" aria-label="Attached file">
      <AttachmentChip
        name={name}
        icon={<FileTypeIcon name={pdfIconName(name)} />}
        detail={sizeLabel(base64)}
        onOpen={onOpen}
        state={state}
        failure={state === ATTACHMENT_CHIP_STATE.FAILED ? (failure ?? name) : undefined}
        reported={reported}
        onRetry={onRetry}
        onRemove={onRemove}
        hover={ATTACHMENT_CHIP_HOVER.NONE}
      />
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
}: {
  ref?: React.Ref<HTMLSpanElement> | undefined;
  state: PictureState;
  alt: string;
  size?: PictureSize | undefined;
  caption: string | undefined;
  captionField?: React.ReactNode;
  onOpen?: (() => void) | undefined;
  pointerOpens?: boolean | undefined;
}): React.JSX.Element {
  const read =
    caption === undefined || caption === "" ? null : (
      <span className={PICTURE_CAPTION_CLASS}>{caption}</span>
    );

  const said =
    captionField === undefined || captionField === null ? (
      read
    ) : (
      <span className={PICTURE_CAPTION_FIELD_CLASS}>{captionField}</span>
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
        <VideoPlayer dataUrl={state.url} label={alt} onExpand={onOpen} />
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.READY && isAudioDataUrl(state.url)) {
    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind} data-audio="">
        <AudioPlayer dataUrl={state.url} label={alt} onExpand={onOpen} />
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.READY && onOpen === undefined) {
    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind}>
        <Card
          as={CARD_ELEMENT.SPAN}
          corner={CARD_CORNER.CONTROL}
          padding={CARD_PADDING.FLUSH}
          className={PICTURE_FRAME_CLASS}
        >
          <PictureImage url={state.url} alt={alt} size={size} />
        </Card>
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.READY) {
    const open = onOpen;

    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind}>
        <PictureTile
          name={alt}
          pointerOpens={pointerOpens}
          onOpen={(event) => {
            event.stopPropagation();
            open?.();
          }}
        >
          <Card
            as={CARD_ELEMENT.SPAN}
            corner={CARD_CORNER.CONTROL}
            padding={CARD_PADDING.FLUSH}
            className={PICTURE_FRAME_CLASS}
          >
            <PictureImage url={state.url} alt={alt} size={size} />
          </Card>
        </PictureTile>
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.READING) {
    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind}>
        <PendingFrame size={size} state={PICTURE_STATE.READING}>
          <PictureStandIn state={PICTURE_STATE.READING} words={alt} />
        </PendingFrame>
        {said}
      </span>
    );
  }

  if (state.kind === PICTURE_STATE.FAILED) {
    return (
      <span ref={ref} className={PICTURE_BLOCK_CLASS} data-state={state.kind}>
        <PendingFrame size={size} state={PICTURE_STATE.FAILED}>
          <PictureStandIn
            state={PICTURE_STATE.FAILED}
            words={alt}
            onRetry={state.retry}
            failure={state.failure}
          />
        </PendingFrame>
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
