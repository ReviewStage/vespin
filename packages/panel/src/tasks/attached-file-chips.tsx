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
import { memo, type ReactNode, useMemo, useRef, useState } from "react";
import { AttachmentViewer, type ViewerAction } from "./attachment-viewer.js";
import { FileTypeIcon } from "./file-type-icon.js";

const BOX_CHIPS = new WeakMap<MessageAttachment, FileChip>();

export function attachmentChips(attachments: readonly MessageAttachment[]): FileChip[] {
  return attachments.map((file) => {
    const known = BOX_CHIPS.get(file);

    if (known !== undefined) return known;

    const chip = {
      name: file.name,
      mediaType: file.mediaType,
      url:
        isUploadedAttachment(file) || file.data === ""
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
  onRemove,
  uploading = false,
}: {
  file: FileChip;
  onOpen: (() => void) | undefined;
  onRemove: (() => void) | undefined;
  uploading?: boolean;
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
      onRemove={onRemove}
      state={uploading ? ATTACHMENT_CHIP_STATE.UPLOADING : ATTACHMENT_CHIP_STATE.READY}
    />
  );
}

function BoxFileChips({
  files,
  onRemove,
  onOpen,
}: {
  files: readonly FileChip[];
  onRemove: (index: number) => void;
  onOpen: (file: FileChip) => void;
}): ReactNode {
  const [ids] = useState(() => new WeakMap<FileChip, string>());
  const minted = useRef(0);

  const idOf = (file: FileChip): string => {
    const known = ids.get(file);

    if (known !== undefined) return known;
    minted.current += 1;
    const id = String(minted.current);
    ids.set(file, id);

    return id;
  };

  return (
    <Inline
      as={LAYOUT_ELEMENT.UL}
      gap={GAP.CONTROL}
      align={ALIGN.STRETCH}
      className="attached-files"
      aria-label="Attached files"
      hidden={files.length === 0}
    >
      {files.map((file, index) => (
        <FileChipOf
          key={idOf(file)}
          file={file}
          onOpen={() => onOpen(file)}
          onRemove={() => onRemove(index)}
        />
      ))}
    </Inline>
  );
}

export const AttachedFileChips = memo(function AttachedFileChips({
  files,
  onRemove,
  uploading = false,
  action,
}: {
  files: readonly FileChip[];
  onRemove?: ((index: number) => void) | undefined;
  uploading?: boolean;
  action?: ViewerAction | undefined;
}): ReactNode {
  const [viewing, setViewing] = useState<number | undefined>(undefined);
  const openable = files.filter((file) => chipBase64(file) !== "");
  const open = (file: FileChip) => setViewing(openable.indexOf(file));

  const viewer =
    viewing === undefined ? null : (
      <AttachmentViewer
        files={openable}
        at={viewing}
        onAt={setViewing}
        onClose={() => setViewing(undefined)}
        action={onRemove === undefined ? action : undefined}
      />
    );

  if (onRemove !== undefined) {
    return (
      <>
        <BoxFileChips files={files} onRemove={onRemove} onOpen={open} />
        {viewer}
      </>
    );
  }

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
          onOpen={() => open(file)}
          onRemove={undefined}
          uploading={uploading}
        />
      ))}
      {viewer}
    </Inline>
  );
});
