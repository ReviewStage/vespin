import {
  ATTACHMENT_VIEW,
  attachmentText,
  attachmentView,
  chipBase64,
  type FileChip,
  sizeLabel,
} from "@repo/features/attachment-model";
import { threadUnread, unreadOpenThreads } from "@repo/features/description-comment-model";
import {
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import type { CommentHolder } from "@repo/features/link-grammar";
import { diagramAlt } from "@repo/features/mermaid-diagram";
import { groupRecordingMarks } from "@repo/features/recording-marks";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { recordingHasSound } from "@repo/features/video-signature";
import { SHORTCUT_KEY, type ShortcutChord, shortcutKeys } from "@repo/settings/shortcuts";
import {
  AUDIO_PLAYER_PLACE,
  AudioPlayer,
  Button,
  ButtonLink,
  CloseIcon,
  CopyButton,
  CornerCount,
  cssCustomProperties,
  DIALOG_SIZE,
  DIALOG_VEIL,
  Dialog,
  DialogCard,
  ErrorState,
  IconButton,
  IMAGE_OPENING,
  type ImageOpening,
  type ImageZoom,
  type MediaRegionBox,
  OneLine,
  PdfPagesSkeleton,
  RecordingStepRail,
  ResizeEdge,
  recordingChapters,
  SidePanelIcon,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  ThumbStrip,
  Tooltip,
  useImageZoom,
  usePageSwipe,
  usePictureExpand,
  VIDEO_PLAYER_PLACE,
  VIDEO_PLAYER_SCRUBBER,
  VideoPlayer,
  type VideoPlayerHandle,
  ZoomImage,
} from "@repo/ui";
import { DIAGRAM_DRAWING } from "@repo/ui/diagram-contract";
import { GLYPH, MessageSquarePlusIcon, MessageSquareTextIcon } from "@repo/ui/icons";
import { REPLAY_PRIVATE, ReplayPrivate } from "@repo/ui/session-replay-marks";
import { isTypingKey } from "@repo/ui/typing-target";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  SquareDashedIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { type RefObject, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { DIAGRAM_REFUSED_LINE, PDF_REFUSED_LINE, useSideBundles } from "../bundle-loader.js";
import {
  copyImageThroughShell,
  copyThroughShell,
  useCopyToast,
  useImageCopyToast,
} from "../copy-feedback.js";
import type { MenuAction } from "../desktop/action-menu.js";
import {
  MEDIA_COMMENT_LAYER,
  MEDIA_COMMENTS,
  MEDIA_REVIEW_PRESS,
} from "../desktop/pages-on-demand.js";
import { PhoneHead, PlaceMore } from "../desktop/phone-head.js";
import { useAppearance, useDrawing } from "../diagram-drawing.js";
import { failureShown } from "../failure-report.js";
import { useMemberDirectory } from "../member-directory.js";
import { RecordingComparisonPlayer } from "../recording-comparison-player.js";
import { toUiRecordingMarks } from "../recording-marks.js";
import { usePhoneRoom } from "../stage-room.js";
import { keptFlag, keptKey, useKept } from "../use-kept.js";
import {
  COMMENTS_FILTER,
  type CommentsFilter,
  holdsFiles,
  unreadComments,
  unreadLabel,
} from "./comment-focus.js";
import {
  COMMENTS_COLUMN,
  COMMENTS_WIDTH,
  useCommentsColumn,
  useCommentsEdge,
} from "./comments-column.js";
import type { PendingMediaComment } from "./description-comments.js";
import { type DescriptionCommentsControl, openThread } from "./description-comments-control.js";
import { FileTypeIcon } from "./file-type-icon.js";
import { useRecountMediaComments } from "./media-comment-counts.js";
import {
  type MediaCommentsContextValue,
  useMediaCommentsContext,
  usePictureCommentHolder,
  usePictureShownBy,
} from "./media-comments-context.js";
import { settlePictureComment, useAnsweredAsk, usePictureCommentAsk } from "./page-section-ask.js";
import { useDescriptionComments } from "./use-description-comments.js";
import { linkPressOf } from "./use-open-link.js";
import { WholeFile, type WholeFileNote } from "./whole-file.js";

const TITLE_CLASS = "attachment-viewer-title m-0 overflow-hidden whitespace-nowrap";

const SIZE_CLASS = "attachment-viewer-size flex-none text-caption text-muted-foreground";

const NOTE_CLASS =
  "attachment-viewer-note flex min-w-0 overflow-clip [overflow-clip-margin:var(--ui-focus-ring-room)] text-caption text-muted-foreground";

const STRIP_LABEL = "Files";

const VIEWER_LABEL = {
  PREVIOUS: "Previous file",
  NEXT: "Next file",
  ZOOM_OUT: "Zoom out",
  ZOOM_IN: "Zoom in",
  COMMENT: "Comment",
  SHOW_COMMENTS: "Show comments",
  HIDE_COMMENTS: "Hide comments",
  ALL_REGIONS: "Show all regions",
  SHOW_CHAPTERS: "Show chapters",
  HIDE_CHAPTERS: "Hide chapters",
  DOWNLOAD: "Download file",
  CLOSE: "Close",
} as const;

const COPY_WHAT = {
  TEXT: "text",
  IMAGE: "image",
} as const;

const ZOOM_CHORD = {
  IN: { key: SHORTCUT_KEY.EQUALS, plain: true },
  OUT: { key: SHORTCUT_KEY.MINUS, plain: true },
} as const satisfies Record<string, ShortcutChord>;

const VIEWER_CHORD = {
  PREVIOUS: { key: SHORTCUT_KEY.LEFT, plain: true },
  NEXT: { key: SHORTCUT_KEY.RIGHT, plain: true },
  CLOSE: { key: SHORTCUT_KEY.ESCAPE, bare: true },
} as const satisfies Record<string, ShortcutChord>;

const EMPTY_COMMENT_FIELD = '.comment-field[data-words="false"][data-held="false"]';

function inEmptyComment(event: React.KeyboardEvent): boolean {
  return event.target instanceof Element && event.target.closest(EMPTY_COMMENT_FIELD) !== null;
}

const NO_NOTES: readonly WholeFileNote[] = [];

export type ViewerAction = {
  readonly label: string;
  readonly icon: React.ReactNode;
} & (
  | { readonly onPress: (file: FileChip) => void; readonly address?: undefined }
  | {
      readonly address: (file: FileChip) => string | undefined;
      readonly onOpen: (address: string) => void;
      readonly onPress?: undefined;
    }
);

function ViewerLink({
  action,
  address,
}: {
  action: Extract<ViewerAction, { onOpen: unknown }>;
  address: string | undefined;
}): React.JSX.Element | null {
  if (address === undefined) return null;

  return (
    <ButtonLink icon={action.icon} href={address} onClick={linkPressOf(action.onOpen, address)}>
      {action.label}
    </ButtonLink>
  );
}

function heldBytes(file: FileChip): boolean {
  return file.url.startsWith("data:");
}

function download(file: FileChip): void {
  const link = document.createElement("a");
  link.href = file.url;
  link.download = file.name;
  link.click();
}

function CopyTextButton({ text }: { text: string }): React.JSX.Element {
  return <CopyButton text={text} what={COPY_WHAT.TEXT} copy={copyThroughShell} />;
}

function CopyImageButton({ url }: { url: string }): React.JSX.Element {
  return <CopyButton key={url} text={url} what={COPY_WHAT.IMAGE} copy={copyImageThroughShell} />;
}

function HeaderButton({
  label,
  chord,
  pressed,
  expanded,
  onClick,
  icon,
}: {
  label: string;
  chord?: ShortcutChord;
  pressed?: boolean | undefined;
  expanded?: boolean | undefined;
  onClick: () => void;
  icon: React.ReactNode;
}): React.JSX.Element {
  return (
    <Tooltip label={label} keys={shortcutKeys(chord)}>
      <IconButton
        icon={icon}
        label={label}
        pressed={pressed}
        aria-expanded={expanded}
        onClick={onClick}
      />
    </Tooltip>
  );
}

function WalkButton({
  label,
  chord,
  onClick,
  icon,
}: {
  label: string;
  chord: ShortcutChord;
  onClick: () => void;
  icon: React.ReactNode;
}): React.JSX.Element {
  return (
    <span className="attachment-viewer-walk flex flex-none rounded-control bg-button-ground shadow-floating-edge [--ui-button-ground:var(--ui-color-well)]">
      <Tooltip label={label} keys={shortcutKeys(chord)}>
        <IconButton icon={icon} label={label} onClick={onClick} />
      </Tooltip>
    </span>
  );
}

const COPIED = { TEXT: "Text copied", IMAGE: "Image copied" } as const;

const VIEWER_THING = "Attachment";

const KEPT_ALL_REGIONS = keptKey("app.mediaCommentAllRegions", keptFlag);

function viewerGroups(input: {
  readonly file: FileChip;
  readonly at: number;
  readonly count: number;
  readonly walk: (step: number) => void;
  readonly text: string | undefined;
  readonly picture: string | undefined;
  readonly held: boolean;
  readonly media: boolean;
  readonly zoom: ImageZoom;
  readonly action: ViewerAction | undefined;
  readonly copyText: (words: string, label: string) => void;
  readonly copyImage: (url: string, label: string) => void;
  readonly commenting?: {
    readonly active: boolean;
    readonly columnOpen: boolean;
    readonly allRegions: boolean;
    readonly onToggle: () => void;
    readonly onToggleColumn: () => void;
    readonly onToggleAllRegions: () => void;
  };
}): MenuAction[][] {
  const { file, at, count, walk, text, picture, held, media, zoom, action, commenting } = input;
  const place = `${String(at + 1)} of ${String(count)}`;

  const walking: MenuAction[] =
    count > 1
      ? [
          {
            label: VIEWER_LABEL.PREVIOUS,
            icon: <ChevronLeftIcon aria-hidden="true" />,
            detail: place,
            onSelect: () => walk(-1),
          },
          {
            label: VIEWER_LABEL.NEXT,
            icon: <ChevronRightIcon aria-hidden="true" />,
            detail: place,
            onSelect: () => walk(1),
          },
        ]
      : [];

  const comments: MenuAction[] =
    commenting === undefined
      ? []
      : [
          {
            label: VIEWER_LABEL.COMMENT,
            icon: <MessageSquarePlusIcon aria-hidden="true" />,
            onSelect: commenting.onToggle,
          },
          {
            label: commenting.columnOpen ? VIEWER_LABEL.HIDE_COMMENTS : VIEWER_LABEL.SHOW_COMMENTS,
            icon: <MessageSquareTextIcon aria-hidden="true" />,
            onSelect: commenting.onToggleColumn,
          },
          allRegionsItem(commenting.allRegions, commenting.onToggleAllRegions),
        ];

  const looking: MenuAction[] = [
    ...(text === undefined
      ? []
      : [
          {
            label: `Copy ${COPY_WHAT.TEXT}`,
            icon: <CopyIcon aria-hidden="true" />,
            onSelect: () => input.copyText(text, COPIED.TEXT),
          },
        ]),
    ...(picture !== undefined && held
      ? [
          {
            label: `Copy ${COPY_WHAT.IMAGE}`,
            icon: <CopyIcon aria-hidden="true" />,
            onSelect: () => input.copyImage(picture, COPIED.IMAGE),
          },
        ]
      : []),
    ...(picture !== undefined
      ? [
          {
            label: VIEWER_LABEL.ZOOM_OUT,
            icon: <ZoomOutIcon aria-hidden="true" />,
            onSelect: () => zoom.step(-1),
          },
          {
            label: VIEWER_LABEL.ZOOM_IN,
            icon: <ZoomInIcon aria-hidden="true" />,
            onSelect: () => zoom.step(1),
          },
        ]
      : []),
  ];

  const keeping: MenuAction[] = [
    ...(action === undefined || !media ? [] : actionItems(action, file)),
    ...(held
      ? [
          {
            label: VIEWER_LABEL.DOWNLOAD,
            icon: <DownloadIcon aria-hidden="true" />,
            onSelect: () => download(file),
          },
        ]
      : []),
  ];

  return [walking, comments, looking, keeping].filter((group) => group.length > 0);
}

function allRegionsItem(shown: boolean, onToggle: () => void): MenuAction {
  return {
    label: VIEWER_LABEL.ALL_REGIONS,
    icon: <SquareDashedIcon aria-hidden="true" />,
    checked: shown,
    onSelect: onToggle,
  };
}

function actionItems(action: ViewerAction, file: FileChip): MenuAction[] {
  const icon = <>{action.icon}</>;

  if (action.address === undefined) {
    return [{ label: action.label, icon, onSelect: () => action.onPress(file) }];
  }

  const address = action.address(file);

  return address === undefined
    ? []
    : [{ label: action.label, icon, onSelect: () => action.onOpen(address) }];
}

interface DiagramShown {
  readonly picture: string | undefined;
  readonly refused: boolean;
  readonly retry: (() => void) | undefined;
}

interface ViewerMediaComments {
  readonly control: DescriptionCommentsControl;
  readonly doors: MediaCommentsContextValue["doors"];
  readonly mediaId: string;
  readonly floatRoom: HTMLElement | null;
  readonly picking: boolean;
  readonly pending: PendingMediaComment | undefined;
  readonly open: string | undefined;
  readonly pointed: string | undefined;
  readonly allRegions: boolean;
  readonly columnOpen: boolean;
  readonly onPointed: (threadId: string | undefined) => void;
  readonly onPick: (region: MediaRegionBox, timestampMs?: number) => void;
  readonly onOpen: (threadId: string | undefined) => void;
  readonly onStopPick: () => void;
  readonly onStarted: (threadId: string) => void;
  readonly onCancel: () => void;
  readonly reviewing: boolean;
}

const NO_COMMENT_TIMES: readonly number[] = [];

function openCommentTimesMs(
  threads: readonly DescriptionCommentThread[] | undefined,
): readonly number[] {
  if (threads === undefined) return NO_COMMENT_TIMES;

  return threads.flatMap((thread) =>
    thread.status === DESCRIPTION_COMMENT_STATUS.OPEN && thread.media?.timestampMs !== undefined
      ? [thread.media.timestampMs]
      : [],
  );
}

function ViewerVideo({
  file,
  phone,
  railOpen,
  player,
  mediaComments,
}: {
  file: FileChip;
  phone: boolean;
  railOpen: boolean;
  player: RefObject<VideoPlayerHandle | null>;
  mediaComments?: ViewerMediaComments | undefined;
}): React.JSX.Element {
  const uiMarks = useMemo(() => toUiRecordingMarks(file.marks), [file.marks]);
  const groups = useMemo(() => groupRecordingMarks(uiMarks), [uiMarks]);
  const chapters = useMemo(() => recordingChapters(uiMarks), [uiMarks]);
  const threads = mediaComments?.control.threads;
  const commentTimesMs = useMemo(() => openCommentTimesMs(threads), [threads]);
  const [timeMs, setTimeMs] = useState(0);

  if (file.comparison !== undefined) {
    return (
      <div
        className="attachment-viewer-body min-h-0 flex-auto flex flex-col overflow-hidden bg-surface"
        {...DIALOG_VEIL}
      >
        <RecordingComparisonPlayer
          beforeDataUrl={file.comparison.beforeUrl}
          afterDataUrl={file.url}
          label={file.alt ?? file.name}
          beforeLabel={file.comparison.beforeLabel}
          afterLabel={file.comparison.afterLabel}
          beforeMarks={file.comparison.beforeMarks}
          afterMarks={file.marks}
          place={VIDEO_PLAYER_PLACE.VIEWER}
        />
      </div>
    );
  }

  const seek = (nextMs: number) => {
    setTimeMs(nextMs);
    player.current?.seek(nextMs);
  };

  const videoOverlay =
    mediaComments === undefined
      ? undefined
      : (videoEl: HTMLVideoElement | null) => (
          <MEDIA_COMMENT_LAYER
            control={mediaComments.control}
            doors={mediaComments.doors}
            media={videoEl}
            floatRoom={mediaComments.floatRoom}
            mediaId={mediaComments.mediaId}
            fileName={file.name}
            video
            videoTimeMs={timeMs}
            picking={mediaComments.picking}
            pending={mediaComments.pending}
            open={mediaComments.open}
            pointed={mediaComments.pointed}
            allRegions={mediaComments.allRegions}
            onPointed={mediaComments.onPointed}
            floats={!mediaComments.columnOpen}
            onBeforePick={() => player.current?.pause()}
            onPick={(region) => {
              player.current?.pause();
              mediaComments.onPick(region, player.current?.currentTimeMs() ?? Math.round(timeMs));
            }}
            onOpen={mediaComments.onOpen}
            onStopPick={mediaComments.onStopPick}
            onStarted={mediaComments.onStarted}
            onCancel={mediaComments.onCancel}
            review={mediaComments.reviewing ? { fileName: file.name } : undefined}
            onSeek={(ms) => {
              player.current?.pause();
              seek(ms);
            }}
          />
        );

  if (uiMarks.length === 0) {
    return (
      <div
        className="attachment-viewer-body min-h-0 flex-auto grid place-items-center overflow-hidden bg-veil"
        {...DIALOG_VEIL}
      >
        <VideoPlayer
          hasSound={recordingHasSound}
          ref={player}
          dataUrl={file.url}
          label={file.alt ?? file.name}
          place={VIDEO_PLAYER_PLACE.VIEWER}
          onTimeChange={setTimeMs}
          overlay={videoOverlay}
        />
      </div>
    );
  }

  return (
    <div
      className={
        phone
          ? "attachment-viewer-body attachment-viewer-chaptered min-h-0 flex-auto flex flex-col overflow-hidden bg-surface"
          : "attachment-viewer-body attachment-viewer-chaptered min-h-0 flex-auto flex items-stretch overflow-hidden bg-surface"
      }
      data-rail-open={phone || railOpen}
      {...DIALOG_VEIL}
    >
      <div
        className="attachment-viewer-video-stage grid grid-cols-1 min-h-0 min-w-0 flex-auto place-items-center overflow-hidden bg-veil"
        {...DIALOG_VEIL}
      >
        <VideoPlayer
          hasSound={recordingHasSound}
          ref={player}
          dataUrl={file.url}
          label={file.alt ?? file.name}
          place={VIDEO_PLAYER_PLACE.VIEWER}
          chapters={chapters.length > 0 ? chapters : undefined}
          commentTimesMs={commentTimesMs}
          scrubber={chapters.length > 0 ? VIDEO_PLAYER_SCRUBBER.SEGMENTED : undefined}
          onTimeChange={setTimeMs}
          overlay={videoOverlay}
        />
      </div>
      {phone || railOpen ? (
        <aside
          className={
            phone
              ? "attachment-viewer-step-rail attachment-viewer-step-rail-stacked flex-none border-t border-border bg-well py-item-gap"
              : "attachment-viewer-step-rail flex min-h-0 flex-none flex-col border-l border-border bg-well py-item-gap"
          }
        >
          <ReplayPrivate>
            <RecordingStepRail
              groups={groups}
              currentTimeMs={timeMs}
              onSeek={seek}
              commentTimesMs={commentTimesMs}
            />
          </ReplayPrivate>
        </aside>
      ) : null}
    </div>
  );
}

function AttachmentBody({
  file,
  base64,
  text,
  diagram,
  zoom,
  phone,
  railOpen,
  videoPlayer,
  mediaComments,
}: {
  file: FileChip;
  base64: string;
  text: string | undefined;
  diagram: DiagramShown;
  zoom: ImageZoom;
  phone: boolean;
  railOpen: boolean;
  videoPlayer: RefObject<VideoPlayerHandle | null>;
  mediaComments?: ViewerMediaComments | undefined;
}): React.JSX.Element {
  const image = attachmentView(file) === ATTACHMENT_VIEW.IMAGE;
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    setImageEl(zoom.imageProps.ref.current);
  }, [zoom.imageProps.ref, file.url, diagram.picture]);

  if (image || diagram.picture !== undefined) {
    return (
      <div
        ref={zoom.frameRef}
        className="attachment-viewer-body relative min-h-0 flex-auto grid touch-none place-items-center overflow-hidden bg-surface"
        {...DIALOG_VEIL}
      >
        <ZoomImage
          zoom={zoom}
          src={diagram.picture ?? file.url}
          alt={image ? (file.alt ?? file.name) : diagramAlt(text ?? "")}
        />
        {mediaComments === undefined ? null : (
          <MEDIA_COMMENT_LAYER
            control={mediaComments.control}
            doors={mediaComments.doors}
            media={imageEl ?? zoom.imageProps.ref.current}
            floatRoom={mediaComments.floatRoom}
            mediaId={mediaComments.mediaId}
            fileName={file.name}
            layoutKey={zoom.imageProps.style?.transform}
            picking={mediaComments.picking}
            pending={mediaComments.pending}
            open={mediaComments.open}
            pointed={mediaComments.pointed}
            allRegions={mediaComments.allRegions}
            onPointed={mediaComments.onPointed}
            floats={!mediaComments.columnOpen}
            onPick={(region) => mediaComments.onPick(region)}
            onOpen={mediaComments.onOpen}
            onStopPick={mediaComments.onStopPick}
            onStarted={mediaComments.onStarted}
            onCancel={mediaComments.onCancel}
            review={mediaComments.reviewing ? { fileName: file.name } : undefined}
          />
        )}
      </div>
    );
  }

  if (attachmentView(file) === ATTACHMENT_VIEW.VIDEO) {
    return (
      <ViewerVideo
        file={file}
        phone={phone}
        railOpen={railOpen}
        player={videoPlayer}
        mediaComments={mediaComments}
      />
    );
  }

  if (attachmentView(file) === ATTACHMENT_VIEW.AUDIO) {
    return (
      <div
        className="attachment-viewer-body min-h-0 flex-auto flex items-center overflow-hidden bg-surface p-ui-24"
        {...DIALOG_VEIL}
      >
        <AudioPlayer
          dataUrl={file.url}
          label={file.alt ?? file.name}
          place={AUDIO_PLAYER_PLACE.VIEWER}
        />
      </div>
    );
  }

  if (text !== undefined) {
    return (
      <div className="attachment-viewer-body min-h-0 flex-auto attachment-viewer-lines mx-auto flex w-viewer-text flex-col bg-card-code">
        {diagram.refused ? (
          <ErrorState
            failure={failureShown({
              surface: FAILURE_SURFACE.DESCRIPTION_DIAGRAM,
              cause: FAILURE_CONDITION.REFUSED,
              refused: true,
            })}
            onRetry={diagram.retry}
          >
            {DIAGRAM_REFUSED_LINE}
          </ErrorState>
        ) : null}
        <WholeFile
          name={file.name}
          text={text.replace(/\r\n/gu, "\n")}
          revision={file.url}
          lit={undefined}
          notes={NO_NOTES}
          findFrom={1}
          findable={false}
        />
      </div>
    );
  }

  if (attachmentView(file) === ATTACHMENT_VIEW.PDF) {
    return (
      <div className="attachment-viewer-body min-h-0 flex-auto flex flex-col">
        <PdfBody file={file} base64={base64} />
      </div>
    );
  }

  return <FileCard file={file} base64={base64} refusal={undefined} />;
}

function FileCard({
  file,
  base64,
  refusal,
}: {
  file: FileChip;
  base64: string;
  refusal: string | undefined;
}): React.JSX.Element {
  return (
    <div
      className="attachment-viewer-body min-h-0 flex-auto flex flex-col items-center justify-center gap-item-gap p-card text-center"
      {...DIALOG_VEIL}
    >
      <FileTypeIcon name={file.name} className="size-12" />
      <p className="mx-0 mt-item-gap mb-0 max-w-full text-section font-ui-semibold wrap-anywhere">
        {file.name}
      </p>
      <p className="mx-0 mt-0 mb-block-gap text-caption text-muted-foreground">
        {sizeLabel(base64)}
      </p>
      {refusal === undefined ? null : <p className="mx-0 mt-0 mb-block-gap text-body">{refusal}</p>}
      <Button icon={<DownloadIcon aria-hidden="true" />} onClick={() => download(file)}>
        {VIEWER_LABEL.DOWNLOAD}
      </Button>
    </div>
  );
}

function PdfBody({ file, base64 }: { file: FileChip; base64: string }): React.JSX.Element {
  const bundle = useQuery(useSideBundles().pdf);
  const refused = <FileCard file={file} base64={base64} refusal={PDF_REFUSED_LINE} />;

  if (bundle.isError) return refused;

  if (bundle.data === undefined) return <PdfPagesSkeleton label={file.name} />;
  const { PdfPages, worker } = bundle.data;
  const started = worker();

  if (started === undefined) return refused;

  return <PdfPages base64={base64} label={file.name} worker={started} refused={refused} />;
}

export function AttachmentViewer({
  files,
  at,
  onAt,
  onClose,
  action,
  note,
  opening = IMAGE_OPENING.FITTED,
  withComments = false,
  openingThread,
  reviews = false,
  commentHolder,
}: {
  files: readonly FileChip[];
  at: number;
  onAt: (at: number) => void;
  onClose: () => void;
  action?: ViewerAction | undefined;
  note?: React.ReactNode;
  opening?: ImageOpening;
  withComments?: boolean;
  openingThread?: string | undefined;
  reviews?: boolean;
  commentHolder?: CommentHolder | undefined;
}): React.JSX.Element | null {
  const titleId = useId();
  const viewer = useRef<HTMLDivElement>(null);
  const [floatRoom, setFloatRoom] = useState<HTMLDivElement | null>(null);
  const videoPlayer = useRef<VideoPlayerHandle>(null);
  const phone = usePhoneRoom();
  const copyText = useCopyToast();
  const copyImage = useImageCopyToast();
  const mediaContext = useMediaCommentsContext();
  const file = files[at];
  const base64 = file === undefined ? "" : chipBase64(file);
  const view = file === undefined ? ATTACHMENT_VIEW.OTHER : attachmentView(file);

  const text =
    view === ATTACHMENT_VIEW.TEXT || view === ATTACHMENT_VIEW.DIAGRAM
      ? attachmentText(base64)
      : undefined;

  const drawn = useDrawing(view === ATTACHMENT_VIEW.DIAGRAM ? text : undefined, useAppearance());

  const diagram: DiagramShown = {
    picture: drawn.drawing?.kind === DIAGRAM_DRAWING.DRAWN ? drawn.drawing.url : undefined,
    refused: drawn.drawing?.kind === DIAGRAM_DRAWING.REFUSED,
    retry: drawn.retry,
  };

  const picture = view === ATTACHMENT_VIEW.IMAGE ? file?.url : diagram.picture;
  const words = picture === undefined ? text : undefined;
  const [opened] = useState({ at, url: file?.url });
  const [railOpen, setRailOpen] = useState(true);
  const [commenting, setCommenting] = useState(false);
  const [commentsOpen, changeCommentsOpen] = useCommentsColumn(COMMENTS_COLUMN.MEDIA, withComments);
  const toggleComments = () => changeCommentsOpen((was) => !was);
  const commentsColumn = useCommentsEdge(COMMENTS_WIDTH.MEDIA, toggleComments);
  const [commentsFilter, setCommentsFilter] = useState<CommentsFilter>(COMMENTS_FILTER.OPEN);
  const [pending, setPending] = useState<PendingMediaComment | undefined>(undefined);
  const [openThreadId, setOpenThreadId] = useState<string | undefined>(undefined);
  const [pointedThreadId, setPointedThreadId] = useState<string | undefined>(undefined);
  const [allRegions, keepAllRegions] = useKept(KEPT_ALL_REGIONS, false);
  const mediaId = file?.mediaId;

  const commentable =
    mediaContext !== undefined &&
    mediaId !== undefined &&
    (view === ATTACHMENT_VIEW.IMAGE ||
      (view === ATTACHMENT_VIEW.VIDEO && file?.comparison === undefined));

  const commentsSubject = useMemo(
    () =>
      commentable && mediaContext !== undefined && mediaId !== undefined ? { mediaId } : undefined,
    [commentable, mediaContext, mediaId],
  );

  const heldBy = usePictureCommentHolder();
  const shownBy = usePictureShownBy();

  const commentsControl = useDescriptionComments(
    commentsSubject,
    true,
    commentHolder ?? heldBy,
    commentHolder === undefined ? shownBy : undefined,
  );

  const recountComments = useRecountMediaComments();
  const { readerId } = useMemberDirectory();
  const openComments = commentsControl?.threads.filter(openThread).length;

  const unreadOpen =
    commentsControl === undefined || readerId === undefined
      ? undefined
      : unreadOpenThreads(commentsControl.threads, readerId);

  useEffect(() => {
    if (openComments !== undefined) recountComments();
  }, [openComments, unreadOpen, recountComments]);

  const [selecting, setSelecting] = useState(withComments);
  const [commentsFor, setCommentsFor] = useState({ at, mediaId });

  if (commentsFor.at !== at || commentsFor.mediaId !== mediaId) {
    setCommentsFor({ at, mediaId });
    setCommenting(false);
    setPending(undefined);
    setOpenThreadId(undefined);
    setPointedThreadId(undefined);
  }

  const pressedAsk = usePictureCommentAsk(commentable ? mediaId : undefined);

  const [openingAsk, setOpeningAsk] = useState(() =>
    openingThread === undefined || mediaId === undefined
      ? undefined
      : { mediaId, threadId: openingThread },
  );

  const commentAsk = openingAsk ?? pressedAsk;

  const settleAsk = (ask: NonNullable<typeof commentAsk>) => {
    if (ask === openingAsk) setOpeningAsk(undefined);
    else settlePictureComment(ask);
  };

  const askedThread = commentsControl?.threads.find((thread) => thread.id === commentAsk?.threadId);

  useAnsweredAsk(commentAsk, settleAsk, askedThread !== undefined, ({ threadId }) => {
    setSelecting(false);
    setCommenting(false);
    setPending(undefined);
    setCommentsFilter(
      askedThread !== undefined && openThread(askedThread)
        ? COMMENTS_FILTER.OPEN
        : COMMENTS_FILTER.RESOLVED,
    );
    setOpenThreadId(threadId);
    changeCommentsOpen(() => true);
  });

  if (selecting && commentsControl?.read === true && askedThread === undefined) {
    setSelecting(false);

    const open = commentsControl.threads
      .filter(openThread)
      .toSorted((one, other) => one.createdAt - other.createdAt);

    const unread =
      readerId === undefined
        ? undefined
        : open.find((thread) => threadUnread(thread, readerId) === true);

    const first = unread ?? open[0];

    if (first !== undefined) setOpenThreadId(first.id);
  }

  const setViewerNode = useCallback((node: HTMLDivElement | null) => {
    viewer.current = node;
    setFloatRoom(node);
  }, []);

  const expand = usePictureExpand(at === opened.at && file?.url === opened.url);
  const close = () => expand.close(onClose);
  const walk = (step: number) => onAt((at + step + files.length) % files.length);

  const dismissComment = () => {
    if (commenting) {
      setCommenting(false);

      return true;
    }

    if (pending !== undefined) {
      setPending(undefined);

      return true;
    }

    if (openThreadId !== undefined) {
      setOpenThreadId(undefined);

      return true;
    }

    return false;
  };

  const cardOverPicture = pending !== undefined || (openThreadId !== undefined && !commentsOpen);

  const zoom = useImageZoom(file?.name ?? "", picture ?? file?.url ?? "", {
    opening,
    onPress: cardOverPicture
      ? () => {
          if (!holdsFiles(viewer)) dismissComment();
        }
      : undefined,
  });

  const toggleCommenting = () => {
    if (commenting) {
      setCommenting(false);

      return;
    }

    setPending(undefined);
    setOpenThreadId(undefined);
    setCommenting(true);
  };

  usePageSwipe({
    enabled: files.length > 1 && !zoom.zoomed && !commenting && pending === undefined,
    surface: viewer,
    onStep: walk,
  });

  if (file === undefined) return null;
  const image = picture !== undefined;
  const held = heldBytes(file);
  const video = view === ATTACHMENT_VIEW.VIDEO;

  const media =
    view === ATTACHMENT_VIEW.IMAGE ||
    video ||
    view === ATTACHMENT_VIEW.AUDIO ||
    view === ATTACHMENT_VIEW.PDF;

  const walking = !phone && files.length > 1;

  const hasMarks =
    file.marks !== undefined && file.marks.length > 0 && file.comparison === undefined;

  const mediaComments: ViewerMediaComments | undefined =
    commentable &&
    mediaContext !== undefined &&
    mediaId !== undefined &&
    commentsControl !== undefined
      ? {
          control: commentsControl,
          doors: mediaContext.doors,
          mediaId,
          floatRoom,
          picking: commenting,
          pending,
          open: openThreadId,
          pointed: pointedThreadId,
          allRegions,
          columnOpen: commentsOpen,
          onPointed: setPointedThreadId,
          onPick: (region, timestampMs) => {
            setCommenting(false);
            setOpenThreadId(undefined);
            setPending({ region, timestampMs });
          },
          onOpen: (threadId) => {
            setPending(undefined);
            setOpenThreadId(threadId);
          },
          onStopPick: () => setCommenting(false),
          onStarted: (threadId) => {
            setPending(undefined);
            setOpenThreadId(threadId);
          },
          onCancel: () => setPending(undefined),
          reviewing: reviews && !phone,
        }
      : undefined;

  const unreadThreads =
    mediaComments === undefined
      ? 0
      : unreadComments(mediaComments.control.threads, mediaComments.doors.me);

  const hug = !phone && video && file.comparison === undefined && !commentsOpen;

  const walkKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;

    const typing = isTypingKey(event);

    if (typing && !inEmptyComment(event)) return;

    if (image && !typing && zoom.keyDown(event)) {
      event.preventDefault();

      return;
    }

    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;

    if (typing && (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)) return;

    if (
      event.target instanceof HTMLVideoElement ||
      (event.target instanceof Element &&
        event.target.closest(".attachment-viewer-step-rail") !== null)
    )
      return;
    event.preventDefault();
    walk(event.key === "ArrowLeft" ? -1 : 1);
  };

  const commentButtons = (
    <>
      <HeaderButton
        label={VIEWER_LABEL.COMMENT}
        pressed={commenting}
        onClick={toggleCommenting}
        icon={<MessageSquarePlusIcon aria-hidden="true" />}
      />
      <HeaderButton
        label={unreadLabel(
          commentsOpen ? VIEWER_LABEL.HIDE_COMMENTS : VIEWER_LABEL.SHOW_COMMENTS,
          unreadThreads,
        )}
        expanded={commentsOpen}
        onClick={toggleComments}
        icon={
          <CornerCount count={unreadThreads}>
            <MessageSquareTextIcon aria-hidden="true" />
          </CornerCount>
        }
      />
    </>
  );

  return (
    <Dialog
      open
      size={DIALOG_SIZE.WINDOW}
      labelledBy={titleId}
      onDismiss={() => {
        if (dismissComment()) return;
        close();
      }}
      onKeyDown={walkKey}
      expand={expand}
    >
      <div
        ref={setViewerNode}
        className={`attachment-viewer ${REPLAY_PRIVATE} relative flex size-full min-h-0 flex-col gap-ui-16`}
        data-view={view}
        data-opening={opening}
        data-hug={hug}
        {...DIALOG_VEIL}
      >
        <div
          className="attachment-viewer-stage flex min-h-0 flex-auto items-center gap-ui-16"
          {...DIALOG_VEIL}
        >
          {walking ? (
            <WalkButton
              label={VIEWER_LABEL.PREVIOUS}
              chord={VIEWER_CHORD.PREVIOUS}
              onClick={() => walk(-1)}
              icon={<ArrowLeftIcon aria-hidden="true" />}
            />
          ) : null}
          <div
            className="attachment-viewer-room grid min-h-0 min-w-0 flex-auto self-stretch place-items-center"
            {...DIALOG_VEIL}
          >
            <DialogCard hug={hug}>
              {phone ? (
                <PhoneHead
                  place="attachment-viewer"
                  start={
                    <HeaderButton
                      label={VIEWER_LABEL.CLOSE}
                      chord={VIEWER_CHORD.CLOSE}
                      onClick={close}
                      icon={<CloseIcon />}
                    />
                  }
                  title={
                    <span className="flex min-w-0 flex-col items-center">
                      <Text
                        as={TEXT_ELEMENT.H2}
                        variant={TEXT_VARIANT.TOOLBAR_TITLE}
                        id={titleId}
                        className={`ui-toolbar-title max-w-full ${TITLE_CLASS}`}
                      >
                        <OneLine>{file.name}</OneLine>
                      </Text>
                      <span className="flex min-w-0 max-w-full">
                        {mediaComments === undefined ? null : commentButtons}
                        {held ? (
                          <span className={`m-0 ${SIZE_CLASS}`}>{sizeLabel(base64)}</span>
                        ) : null}
                        {note === undefined || note === null ? null : (
                          <span className={`my-0 mr-0 ml-ui-8 ${NOTE_CLASS}`}>{note}</span>
                        )}
                      </span>
                    </span>
                  }
                  end={
                    <PlaceMore
                      thing={VIEWER_THING}
                      shown
                      groups={() =>
                        viewerGroups({
                          file,
                          at,
                          count: files.length,
                          walk,
                          text: words,
                          picture,
                          held,
                          media,
                          zoom,
                          action,
                          copyText,
                          copyImage,
                          ...(mediaComments === undefined
                            ? undefined
                            : {
                                commenting: {
                                  active: commenting,
                                  columnOpen: commentsOpen,
                                  allRegions,
                                  onToggle: toggleCommenting,
                                  onToggleColumn: toggleComments,
                                  onToggleAllRegions: () => keepAllRegions(!allRegions),
                                },
                              }),
                        })
                      }
                    />
                  }
                />
              ) : (
                <header className="flex flex-none items-center gap-tight-gap border-b border-border py-ui-4 pr-item-gap pl-list-inset">
                  <FileTypeIcon
                    name={file.name}
                    className="mr-tight-gap size-control-icon flex-none"
                  />
                  <Text
                    as={TEXT_ELEMENT.H2}
                    variant={TEXT_VARIANT.SECTION}
                    id={titleId}
                    className={TITLE_CLASS}
                  >
                    <OneLine>{file.name}</OneLine>
                  </Text>
                  <span className={`my-0 mr-auto ml-tight-gap ${SIZE_CLASS}`}>
                    {held ? sizeLabel(base64) : null}
                  </span>
                  {note === undefined || note === null ? null : (
                    <span className={`my-0 mr-auto ml-block-gap ${NOTE_CLASS}`}>{note}</span>
                  )}
                  {words === undefined ? null : <CopyTextButton text={words} />}
                  {picture === undefined ? null : (
                    <>
                      {held ? <CopyImageButton url={picture} /> : null}
                      <HeaderButton
                        label={VIEWER_LABEL.ZOOM_OUT}
                        chord={ZOOM_CHORD.OUT}
                        onClick={() => zoom.step(-1)}
                        icon={<ZoomOutIcon aria-hidden="true" />}
                      />
                      <HeaderButton
                        label={VIEWER_LABEL.ZOOM_IN}
                        chord={ZOOM_CHORD.IN}
                        onClick={() => zoom.step(1)}
                        icon={<ZoomInIcon aria-hidden="true" />}
                      />
                    </>
                  )}
                  {action === undefined || !media ? null : action.address === undefined ? (
                    <Button icon={action.icon} onClick={() => action.onPress(file)}>
                      {action.label}
                    </Button>
                  ) : (
                    <ViewerLink action={action} address={action.address(file)} />
                  )}
                  {mediaComments === undefined ? null : (
                    <>
                      {mediaComments.reviewing ? (
                        <MEDIA_REVIEW_PRESS
                          control={mediaComments.control}
                          mediaId={mediaComments.mediaId}
                          fileName={file.name}
                        />
                      ) : null}
                      {commentButtons}
                      <PlaceMore
                        thing={VIEWER_THING}
                        shown
                        groups={() => [
                          [allRegionsItem(allRegions, () => keepAllRegions(!allRegions))],
                        ]}
                      />
                    </>
                  )}
                  {held ? (
                    <HeaderButton
                      label={VIEWER_LABEL.DOWNLOAD}
                      onClick={() => download(file)}
                      icon={<DownloadIcon aria-hidden="true" />}
                    />
                  ) : null}
                  {video && hasMarks ? (
                    <HeaderButton
                      label={railOpen ? VIEWER_LABEL.HIDE_CHAPTERS : VIEWER_LABEL.SHOW_CHAPTERS}
                      onClick={() => setRailOpen((was) => !was)}
                      icon={<SidePanelIcon />}
                    />
                  ) : null}
                  <HeaderButton
                    label={VIEWER_LABEL.CLOSE}
                    chord={VIEWER_CHORD.CLOSE}
                    onClick={close}
                    icon={<CloseIcon />}
                  />
                </header>
              )}
              <div className="flex min-h-0 flex-auto overflow-hidden">
                <AttachmentBody
                  key={at}
                  file={file}
                  base64={base64}
                  text={text}
                  diagram={diagram}
                  zoom={zoom}
                  phone={phone}
                  railOpen={railOpen}
                  videoPlayer={videoPlayer}
                  mediaComments={mediaComments}
                />
                {mediaComments === undefined || !commentsOpen ? null : (
                  <aside
                    className="page-comments-column flex-none border-l border-border bg-well"
                    aria-label="Comments"
                    style={cssCustomProperties({
                      "--page-comments-width": `${commentsColumn.width}px`,
                    })}
                  >
                    {phone ? null : <ResizeEdge edge={commentsColumn.edge} />}
                    <MEDIA_COMMENTS
                      control={mediaComments.control}
                      doors={mediaComments.doors}
                      mediaSrc={picture}
                      open={openThreadId}
                      filter={commentsFilter}
                      onFilter={setCommentsFilter}
                      onOpen={(thread) => setOpenThreadId(thread?.id)}
                      onPointed={setPointedThreadId}
                      review={mediaComments.reviewing ? { fileName: file.name } : undefined}
                      onSeek={
                        video
                          ? (ms) => {
                              videoPlayer.current?.pause();
                              videoPlayer.current?.seek(ms);
                            }
                          : undefined
                      }
                    />
                  </aside>
                )}
              </div>
            </DialogCard>
          </div>
          {walking ? (
            <WalkButton
              label={VIEWER_LABEL.NEXT}
              chord={VIEWER_CHORD.NEXT}
              onClick={() => walk(1)}
              icon={<ArrowRightIcon aria-hidden="true" />}
            />
          ) : null}
        </div>
        {walking ? (
          <div className="attachment-viewer-strip flex flex-none justify-center" {...DIALOG_VEIL}>
            <ThumbStrip
              label={STRIP_LABEL}
              items={files.map((each) => {
                const view = attachmentView(each);
                const drawn = view === ATTACHMENT_VIEW.IMAGE || view === ATTACHMENT_VIEW.VIDEO;

                const glyph =
                  view === ATTACHMENT_VIEW.AUDIO ? (
                    <GLYPH.SOUND_CLIP />
                  ) : drawn ? undefined : (
                    <FileTypeIcon name={each.name} />
                  );

                return {
                  name: each.name,
                  image: view === ATTACHMENT_VIEW.IMAGE ? each.url : undefined,
                  video: view === ATTACHMENT_VIEW.VIDEO ? each.url : undefined,
                  glyph,
                };
              })}
              at={at}
              onPick={onAt}
            />
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
