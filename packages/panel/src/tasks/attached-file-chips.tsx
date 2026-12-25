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
} from "@repo/features/attachment-model";
import {
  ALIGN,
  ATTACHMENT_CHIP_STATE,
  AttachmentChip,
  GAP,
  Inline,
  LAYOUT_ELEMENT,
} from "@repo/ui";
import { memo, type ReactNode, useMemo, useState } from "react";
import { uploadPreviewUrl } from "../attachment-upload.js";
import { AttachmentViewer, type ViewerAction } from "./attachment-viewer.js";
import { FileTypeIcon } from "./file-type-icon.js";
import { type MediaCommentCount, useMediaCommentCounts } from "./media-comment-counts.js";
import { useOpenOnPictureAsk } from "./page-section-ask.js";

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
  uploading = false,
  comments,
}: {
  file: FileChip;
  onOpen: () => void;
  onOpenComments: () => void;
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

  return (
    <AttachmentChip
      name={file.name}
      image={thumbnail ? file.url : undefined}
      icon={<FileTypeIcon name={file.name} />}
      detail={base64 === "" ? undefined : text === undefined ? sizeLabel(base64) : linesLabel(text)}
      peek={text === undefined ? undefined : peekOf(text)}
      onOpen={base64 === "" ? undefined : onOpen}
      state={uploading ? ATTACHMENT_CHIP_STATE.UPLOADING : ATTACHMENT_CHIP_STATE.READY}
      openComments={base64 === "" ? undefined : comments?.open}
      unreadComments={comments?.unread}
      onOpenComments={onOpenComments}
    />
  );
}

export function mediaIdsOf(files: readonly FileChip[]): readonly string[] {
  return files.flatMap((file) => (file.mediaId === undefined ? [] : [file.mediaId]));
}

export const AttachedFileChips = memo(function AttachedFileChips({
  files,
  uploading = false,
  action,
}: {
  files: readonly FileChip[];
  uploading?: boolean;
  action?: ViewerAction | undefined;
}): ReactNode {
  const [viewing, setViewing] = useState<number | undefined>(undefined);
  const [commentsAsked, setCommentsAsked] = useState(false);
  const openable = files.filter((file) => chipBase64(file) !== "");

  const open = (file: FileChip, withComments: boolean) => {
    setCommentsAsked(withComments);
    setViewing(openable.indexOf(file));
  };

  const comments = useMediaCommentCounts(files.map((file) => file.mediaId));

  useOpenOnPictureAsk(mediaIdsOf(openable), (mediaId) => {
    setCommentsAsked(true);
    setViewing(openable.findIndex((file) => file.mediaId === mediaId));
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
          uploading={uploading}
          comments={comments[index]}
        />
      ))}
      {viewer}
    </Inline>
  );
});
