import { createContext, type ReactNode, use, useState } from "react";
import { TRY_AGAIN } from "../../action-words.js";
import { cn } from "../../cn.js";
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
import { SpinnerRing } from "../spinner/spinner.js";
import { Tooltip } from "../tooltip/hint.js";
import {
  UPLOAD_COVER_SIZE,
  UPLOAD_COVER_STATE,
  UploadCover,
} from "../upload-cover/upload-cover.js";
import { UPLOAD_METER_PLACE, UploadMeter } from "../upload-cover/upload-meter.js";

export const ATTACHMENTS_VARIANT = {
  GRID: "grid",
  INLINE: "inline",
} as const;

export type AttachmentsVariant = (typeof ATTACHMENTS_VARIANT)[keyof typeof ATTACHMENTS_VARIANT];

export const ATTACHMENT_STATE = {
  READY: "ready",
  UPLOADING: "uploading",
  FAILED: "failed",
} as const;

export type AttachmentState = (typeof ATTACHMENT_STATE)[keyof typeof ATTACHMENT_STATE];

export const ATTACHMENT_HOVER = {
  CARD: "card",
  NONE: "none",
} as const;

export type AttachmentHover = (typeof ATTACHMENT_HOVER)[keyof typeof ATTACHMENT_HOVER];

export interface AttachmentData {
  readonly name: string;
  readonly image?: string | undefined;
  readonly icon?: ReactNode;
  readonly detail?: string | undefined;
}

interface AttachmentContextValue {
  readonly data: AttachmentData;
  readonly state: AttachmentState;
  readonly failure: string | undefined;
  readonly onRetry: (() => void) | undefined;
  readonly onRemove: (() => void) | undefined;
}

const AttachmentsContext = createContext<AttachmentsVariant>(ATTACHMENTS_VARIANT.GRID);

const AttachmentContext = createContext<AttachmentContextValue | undefined>(undefined);

function useAttachment(): AttachmentContextValue {
  const attachment = use(AttachmentContext);

  if (attachment === undefined) throw new Error("An attachment's parts stand inside Attachment.");

  return attachment;
}

const LIST = "ui-attachments m-0 flex max-w-full list-none flex-wrap items-start gap-ui-8 p-0";

const ITEM = "ui-attachment group/attachment relative flex";

const ITEM_VARIANT = {
  [ATTACHMENTS_VARIANT.GRID]: "size-attachment-tile flex-none",
  [ATTACHMENTS_VARIANT.INLINE]: "h-attachment-inline max-w-attachment-inline-max",
} as const satisfies Record<AttachmentsVariant, string>;

const TRIGGER =
  "ui-attachment-trigger m-0 flex min-w-0 flex-[1_1_auto] items-center rounded-ui-8 border border-border bg-surface p-0 text-left text-muted-foreground [font-family:inherit] [font-style:inherit] [font-weight:inherit] leading-[inherit] text-caption-inline transition-[background-color,border-color] duration-(--ui-duration-hover) ease-motion-exit";

const TRIGGER_VARIANT = {
  [ATTACHMENTS_VARIANT.GRID]: "size-full",
  [ATTACHMENTS_VARIANT.INLINE]: "gap-ui-6 pr-ui-8 pl-ui-6",
} as const satisfies Record<AttachmentsVariant, string>;

const TRIGGER_BESIDE_REMOVE = {
  [ATTACHMENTS_VARIANT.GRID]: "",
  [ATTACHMENTS_VARIANT.INLINE]: "pr-ui-32",
} as const satisfies Record<AttachmentsVariant, string>;

const TRIGGER_PRESS =
  "cursor-press hover:border-border-strong hover:bg-fill-strong focus-visible:border-border-strong";

const PREVIEW =
  "ui-attachment-preview relative flex flex-none items-center justify-center overflow-hidden";

const PREVIEW_VARIANT = {
  [ATTACHMENTS_VARIANT.GRID]: "size-full rounded-attachment-preview [&>svg]:size-icon-20",
  [ATTACHMENTS_VARIANT.INLINE]: "size-icon-20 rounded-ui-6 [&>svg]:size-icon-16",
} as const satisfies Record<AttachmentsVariant, string>;

const REMOVE =
  "ui-attachment-remove m-0 flex flex-none items-center justify-center border-0 p-0 text-muted-foreground transition-[color,opacity] duration-(--ui-duration-hover) ease-motion-exit hover:not-disabled:text-foreground [&_svg]:size-attachment-glyph";

const REMOVE_VARIANT = {
  [ATTACHMENTS_VARIANT.GRID]:
    "absolute top-ui-6 right-ui-6 size-ui-24 rounded-ui-full bg-background shadow-attachment-disc opacity-0 group-hover/attachment:not-disabled:opacity-100 focus-visible:not-disabled:opacity-100 no-hover:not-disabled:opacity-100",
  [ATTACHMENTS_VARIANT.INLINE]:
    "absolute top-ui-4 right-ui-4 size-ui-24 rounded-ui-6 bg-transparent hover:not-disabled:bg-fill-strong disabled:opacity-disabled",
} as const satisfies Record<AttachmentsVariant, string>;

const LANDED =
  "ui-attachment-landed pointer-events-none absolute -right-ui-6 -bottom-ui-6 flex size-ui-16 items-center justify-center rounded-ui-full bg-background text-complete shadow-attachment-disc [&_svg]:size-attachment-glyph [&_svg]:text-inherit";

export function Attachments({
  variant = ATTACHMENTS_VARIANT.GRID,
  label,
  inText = false,
  className,
  children,
}: {
  variant?: AttachmentsVariant | undefined;
  label: string;
  inText?: boolean | undefined;
  className?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <AttachmentsContext value={variant}>
      {inText ? (
        // biome-ignore lint/a11y/useSemanticElements: a paragraph holds no `ul`, so the list is a span.
        <span className={cn(LIST, className)} role="list" aria-label={label}>
          {children}
        </span>
      ) : (
        <ul className={cn(LIST, className)} aria-label={label}>
          {children}
        </ul>
      )}
    </AttachmentsContext>
  );
}

function useLanded(state: AttachmentState): boolean {
  const [was, setWas] = useState(state);
  const [landed, setLanded] = useState(false);

  if (state !== was) {
    setWas(state);
    setLanded(was === ATTACHMENT_STATE.UPLOADING && state === ATTACHMENT_STATE.READY);
  }

  return landed;
}

export function Attachment({
  data,
  state = ATTACHMENT_STATE.READY,
  failure,
  onRetry,
  reported,
  onRemove,
  lands = true,
  peek,
  hover = ATTACHMENT_HOVER.CARD,
  children,
}: {
  data: AttachmentData;
  state?: AttachmentState | undefined;
  failure?: string | undefined;
  onRetry?: (() => void) | undefined;
  reported?: ReportedFailure | Unreported | undefined;
  onRemove?: (() => void) | undefined;
  lands?: boolean | undefined;
  peek?: string | undefined;
  hover?: AttachmentHover | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const variant = use(AttachmentsContext);
  const { name, image, icon, detail } = data;
  const retry = state === ATTACHMENT_STATE.FAILED ? onRetry : undefined;
  const landed = useLanded(state);
  useFailureDetails(retry !== undefined && isReported(reported) ? reported : undefined);

  const item = (
    <li className={`${ITEM} ${ITEM_VARIANT[variant]}`}>
      {children}
      {state === ATTACHMENT_STATE.UPLOADING ? (
        <UploadMeter name={name} place={UPLOAD_METER_PLACE.CHIP} />
      ) : null}
      {landed && lands ? (
        <span className={LANDED} aria-hidden="true">
          <CheckIcon />
        </span>
      ) : null}
    </li>
  );

  const glyph =
    image === undefined ? icon : <img className="rounded-ui-6 object-cover" src={image} alt="" />;

  const card =
    state === ATTACHMENT_STATE.READY ? (
      <HoverCard>
        <HoverCardHead glyph={glyph} name={name} sub={detail} />
        {peek === undefined ? null : (
          <FileText text={peek} label={name} extent={FILE_TEXT_EXTENT.PEEK} />
        )}
      </HoverCard>
    ) : undefined;

  const hinted =
    retry !== undefined ? (
      <Tooltip label={failure ?? name}>{item}</Tooltip>
    ) : hover === ATTACHMENT_HOVER.NONE ? (
      item
    ) : (
      <Tooltip label={name} card={card}>
        {item}
      </Tooltip>
    );

  return (
    <AttachmentContext value={{ data, state, failure, onRetry: retry, onRemove }}>
      {hinted}
    </AttachmentContext>
  );
}

export function AttachmentTrigger({
  onOpen,
  children,
}: {
  onOpen?: (() => void) | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const variant = use(AttachmentsContext);
  const { data, state, onRetry, onRemove } = useAttachment();

  const className = cn(
    TRIGGER,
    TRIGGER_VARIANT[variant],
    onRemove === undefined ? undefined : TRIGGER_BESIDE_REMOVE[variant],
  );

  const onPress = onRetry ?? (state === ATTACHMENT_STATE.READY ? onOpen : undefined);

  if (onPress === undefined) return <span className={className}>{children}</span>;

  return (
    <button
      type="button"
      className={cn(className, TRIGGER_PRESS)}
      aria-label={onRetry === undefined ? `Open ${data.name}` : `${TRY_AGAIN}: ${data.name}`}
      onClick={onPress}
    >
      {children}
    </button>
  );
}

function StateGlyph(): ReactNode {
  const { data, state, onRetry } = useAttachment();

  if (state === ATTACHMENT_STATE.UPLOADING) {
    return (
      <span className="inline-flex size-icon-16 flex-none" aria-hidden="true">
        <SpinnerRing />
      </span>
    );
  }

  if (onRetry !== undefined) {
    return (
      <span className="inline-flex flex-none text-danger [&>svg]:size-icon-16" aria-hidden="true">
        <AlertIcon />
      </span>
    );
  }

  return data.icon;
}

export function AttachmentPreview(): React.JSX.Element {
  const variant = use(AttachmentsContext);
  const { data, state, onRetry } = useAttachment();
  const drawn = state !== ATTACHMENT_STATE.FAILED || onRetry !== undefined;

  return (
    <span className={`${PREVIEW} ${PREVIEW_VARIANT[variant]}`}>
      {drawn && data.image !== undefined ? (
        <>
          <img className="size-full object-cover" src={data.image} alt={data.name} />
          {state === ATTACHMENT_STATE.READY ? null : (
            <UploadCover
              size={UPLOAD_COVER_SIZE.CHIP}
              state={
                state === ATTACHMENT_STATE.UPLOADING
                  ? UPLOAD_COVER_STATE.UPLOADING
                  : UPLOAD_COVER_STATE.FAILED
              }
            />
          )}
        </>
      ) : (
        <StateGlyph />
      )}
    </span>
  );
}

export function AttachmentInfo(): React.JSX.Element | null {
  const variant = use(AttachmentsContext);
  const { data, state, failure, onRetry } = useAttachment();

  if (variant === ATTACHMENTS_VARIANT.GRID) return null;

  const words =
    state === ATTACHMENT_STATE.FAILED && onRetry === undefined ? (failure ?? data.name) : data.name;

  return (
    <>
      <ClippedLine
        className="ui-attachment-name overflow-hidden whitespace-nowrap text-foreground"
        as={ONE_LINE_ELEMENT.SPAN}
        end={ONE_LINE_END.ELLIPSIS}
        words={words}
      >
        <ReplayPrivate>{words}</ReplayPrivate>
      </ClippedLine>
      {onRetry !== undefined ? (
        <span className="ui-attachment-retry inline-flex flex-none items-center gap-icon-gap-compact font-emphasis text-foreground [&>svg]:size-caption-glyph">
          <RetryIcon />
          {TRY_AGAIN}
        </span>
      ) : data.detail === undefined ? null : (
        <span className="ui-attachment-detail flex-none">{data.detail}</span>
      )}
    </>
  );
}

export function AttachmentComments({
  count = 0,
  unread,
  onPress,
}: {
  count?: number | undefined;
  unread?: boolean | undefined;
  onPress?: (() => void) | undefined;
}): React.JSX.Element | null {
  const { state } = useAttachment();

  if (state !== ATTACHMENT_STATE.READY) return null;

  return (
    <PictureCommentMark
      count={count}
      unread={unread}
      place={PICTURE_COMMENT_MARK_PLACE.EDGE}
      onPress={onPress}
    />
  );
}

export function AttachmentRemove({
  disabled = false,
}: {
  disabled?: boolean | undefined;
}): React.JSX.Element | null {
  const variant = use(AttachmentsContext);
  const { data, onRemove } = useAttachment();

  if (onRemove === undefined) return null;

  return (
    <button
      type="button"
      className={`${REMOVE} ${REMOVE_VARIANT[variant]}`}
      aria-label={`Remove ${data.name}`}
      disabled={disabled}
      onClick={onRemove}
    >
      <RemoveIcon />
    </button>
  );
}
