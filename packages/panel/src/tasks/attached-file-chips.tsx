import { isUploadedAttachment, type MessageAttachment } from "@repo/features/agent-wire";
import {
  ATTACHMENT_VIEW,
  attachmentText,
  attachmentView,
  chipBase64,
  type FileChip,
  linesLabel,
  peekOf,
  sizeLabel,
  UPLOADING_WORDS,
} from "@repo/features/attachment-model";
import {
  ALIGN,
  ATTACHMENT_STATE,
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
  FILE_TEXT_EXTENT,
  FileText,
  GAP,
  HoverCard,
  HoverCardHead,
  Inline,
  LAYOUT_ELEMENT,
  PICTURE_COMMENT_MARK_PLACE,
  PictureCommentMark,
  SPINNER_SIZE,
  SpinnerRing,
  Tooltip,
  UPLOAD_COVER_SIZE,
  UPLOAD_COVER_STATE,
  UploadCover,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { memo, type ReactNode, useMemo, useState } from "react";
import { uploadPreviewUrl } from "../attachment-upload.js";
import { AttachmentViewer, type ViewerAction } from "./attachment-viewer.js";
import { FileTypeIcon } from "./file-type-icon.js";
import { type MediaCommentCount, useMediaCommentCounts } from "./media-comment-counts.js";
import { useOpenOnPictureAsk } from "./page-section-ask.js";
import { useOpenInThread } from "./thread-gallery.js";

const BOX_CHIPS = new WeakMap<MessageAttachment, FileChip>();

export function attachmentChips(attachments: readonly MessageAttachment[]): FileChip[] {
  return attachments.map((file) => {
    const known = BOX_CHIPS.get(file);

    if (known !== undefined) return known;

    const chip = {
      name: file.name,
      mediaType: file.mediaType,
      url: isUploadedAttachment(file)
        ? uploadPreviewUrl(file)
        : file.data === ""
          ? ""
          : `data:${file.mediaType};base64,${file.data}`,
    };

    BOX_CHIPS.set(file, chip);

    return chip;
  });
}

function wordsOf(base64: string): string | undefined {
  try {
    return attachmentText(base64);
  } catch {
    return undefined;
  }
}

function FileChipOf({
  file,
  onOpen,
  onOpenComments,
  onRemove,
  uploading = false,
  comments,
}: {
  file: FileChip;
  onOpen: () => void;
  onOpenComments: () => void;
  onRemove: (() => void) | undefined;
  uploading?: boolean;
  comments: MediaCommentCount | undefined;
}): React.JSX.Element {
  const base64 = chipBase64(file);
  const view = base64 === "" ? ATTACHMENT_VIEW.OTHER : attachmentView(file);
  const thumbnail = view === ATTACHMENT_VIEW.IMAGE;

  const text = useMemo(
    () => (view === ATTACHMENT_VIEW.TEXT ? wordsOf(base64) : undefined),
    [view, base64],
  );

  const here = base64 !== "";
  const size = !here ? undefined : text === undefined ? sizeLabel(base64) : linesLabel(text);
  const detail = uploading ? UPLOADING_WORDS : size;
  const icon = <FileTypeIcon name={file.name} />;

  const card = uploading ? undefined : (
    <HoverCard>
      <HoverCardHead
        glyph={
          thumbnail ? <img className="rounded-ui-6 object-cover" src={file.url} alt="" /> : icon
        }
        name={<ReplayPrivate>{file.name}</ReplayPrivate>}
        sub={size}
      />
      {text === undefined ? null : (
        <FileText text={peekOf(text)} label={file.name} extent={FILE_TEXT_EXTENT.PEEK} />
      )}
    </HoverCard>
  );

  return (
    <Tooltip label={file.name} card={card}>
      <Attachment
        render={<li />}
        state={uploading ? ATTACHMENT_STATE.UPLOADING : ATTACHMENT_STATE.DONE}
      >
        {thumbnail ? (
          <AttachmentMedia variant="image">
            <img src={file.url} alt="" />
            {uploading ? (
              <UploadCover size={UPLOAD_COVER_SIZE.CHIP} state={UPLOAD_COVER_STATE.UPLOADING} />
            ) : null}
          </AttachmentMedia>
        ) : (
          <AttachmentMedia>
            {uploading ? <SpinnerRing size={SPINNER_SIZE.SMALL} /> : icon}
          </AttachmentMedia>
        )}
        <AttachmentContent>
          <AttachmentTitle>
            <ReplayPrivate>{file.name}</ReplayPrivate>
          </AttachmentTitle>
          {detail === undefined ? null : <AttachmentDescription>{detail}</AttachmentDescription>}
        </AttachmentContent>
        {here && !uploading ? (
          <>
            <AttachmentTrigger aria-label={`Open ${file.name}`} onClick={onOpen} />
            <PictureCommentMark
              count={comments?.open ?? 0}
              unread={comments?.unread}
              place={PICTURE_COMMENT_MARK_PLACE.OVERHANG}
              onPress={onOpenComments}
            />
          </>
        ) : null}
        {onRemove === undefined ? null : (
          <AttachmentActions>
            <AttachmentAction
              aria-label={`Remove ${file.name}`}
              disabled={uploading}
              onClick={onRemove}
            >
              <GLYPH.CLOSE />
            </AttachmentAction>
          </AttachmentActions>
        )}
      </Attachment>
    </Tooltip>
  );
}

export function mediaIdsOf(files: readonly FileChip[]): readonly string[] {
  return files.flatMap((file) => (file.mediaId === undefined ? [] : [file.mediaId]));
}

export const AttachedFileChips = memo(function AttachedFileChips({
  files,
  uploading = false,
  action,
  onRemove,
}: {
  files: readonly FileChip[];
  uploading?: boolean;
  action?: ViewerAction | undefined;
  onRemove?: ((index: number) => void) | undefined;
}): ReactNode {
  const [viewing, setViewing] = useState<number | undefined>(undefined);
  const [commentsAsked, setCommentsAsked] = useState(false);
  const openable = files.filter((file) => chipBase64(file) !== "");

  const openInThread = useOpenInThread();

  const open = (file: FileChip, withComments: boolean) => {
    if (openInThread(file.mediaId ?? file.url, withComments)) return;
    setCommentsAsked(withComments);
    setViewing(openable.indexOf(file));
  };

  const comments = useMediaCommentCounts(files.map((file) => file.mediaId));

  useOpenOnPictureAsk(mediaIdsOf(openable), (mediaId) => {
    const file = openable.find((each) => each.mediaId === mediaId);

    if (file !== undefined) open(file, true);
  });

  const viewer =
    viewing === undefined ? null : (
      <AttachmentViewer
        files={openable}
        at={viewing}
        onAt={setViewing}
        onClose={() => setViewing(undefined)}
        action={action}
        withComments={commentsAsked}
        reviews
      />
    );

  if (files.length === 0) return null;

  return (
    <Inline
      as={LAYOUT_ELEMENT.UL}
      gap={GAP.CONTROL}
      align={ALIGN.STRETCH}
      className="attached-files"
      aria-label="Attached files"
    >
      {files.map((file, index) => (
        <FileChipOf
          key={`${String(index)}-${file.name}`}
          file={file}
          onOpen={() => open(file, false)}
          onOpenComments={() => open(file, true)}
          onRemove={onRemove === undefined ? undefined : () => onRemove(index)}
          uploading={uploading}
          comments={comments[index]}
        />
      ))}
      {viewer}
    </Inline>
  );
});
