import { chipBase64, type FileChip } from "@repo/features/attachment-model";
import { isVideoType } from "@repo/features/conversation-picture-wire";
import {
  fileMarkers,
  isPictureName,
  type MarkedPictures,
  markedPictures,
} from "@repo/features/file-marker";
import { AttachmentRef, PICTURE_COMMENT_MARK_PLACE, PictureCommentCount } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { Predicate } from "effect";
import { createContext, Fragment, type ReactNode, useState } from "react";
import { mediaIdsOf } from "./attached-file-chips.js";
import { AttachmentViewer, type ViewerAction } from "./attachment-viewer.js";
import { FileTypeIcon } from "./file-type-icon.js";
import { useMediaCommentCounts } from "./media-comment-counts.js";
import { useOpenOnPictureAsk } from "./page-section-ask.js";
import { useOpenInThread } from "./thread-gallery.js";

export interface WordFiles {
  readonly names: ReadonlySet<string>;
  readonly chip: (name: string) => ReactNode;
  readonly file: (name: string) => FileChip | undefined;
}

export const WordFilesContext = createContext<WordFiles | undefined>(undefined);

function namedBy(file: NamedFile, name: string): boolean {
  if (file.name !== name) return false;

  return !isPictureName(name) || file.mediaType.startsWith("image/");
}

export function filesByName(files: readonly FileChip[]): Pick<WordFiles, "file"> {
  return { file: (name) => files.find((each) => namedBy(each, name)) };
}

interface NamedFile {
  readonly name: string;
  readonly mediaType: string;
}

export function markedPictureFiles<File extends NamedFile>(
  words: string,
  files: readonly File[],
  drawn?: ReadonlySet<File>,
): MarkedPictures<File> {
  return markedPictures(words, files, {
    nameOf: (file) => file.name,
    isPicture: (file) => file.mediaType.startsWith("image/") && drawn?.has(file) !== true,
    renamed: (file, name) => ({ ...file, name }),
  });
}

export function WordFileChip({
  name,
  file,
  onOpen,
  uploading = false,
  openComments = 0,
  unreadComments = false,
  onOpenComments,
}: {
  name: string;
  file: FileChip | undefined;
  onOpen?: ((name: string) => void) | undefined;
  uploading?: boolean | undefined;
  openComments?: number | undefined;
  unreadComments?: boolean | undefined;
  onOpenComments?: ((name: string) => void) | undefined;
}): React.JSX.Element {
  const here = file !== undefined && (chipBase64(file) !== "" || file.url !== "");
  const open = here && onOpen !== undefined ? () => onOpen(name) : undefined;
  const picture = file === undefined ? isPictureName(name) : file.mediaType.startsWith("image/");
  const video = file !== undefined && isVideoType(file.mediaType);

  const ref = (
    <AttachmentRef
      name={name}
      image={picture && here ? file.url : undefined}
      video={video && here ? file.url : undefined}
      glyph={picture ? undefined : video ? <GLYPH.RECORDING /> : <FileTypeIcon name={name} />}
      onOpen={open}
      hint={onOpen !== undefined}
      uploading={uploading}
    />
  );

  const openCommentsOf = here ? onOpenComments : undefined;

  return openComments > 0 ? (
    <span className="me-ui-4">
      <PictureCommentCount
        count={openComments}
        unread={unreadComments}
        place={PICTURE_COMMENT_MARK_PLACE.OVERHANG}
        onPress={openCommentsOf === undefined ? undefined : () => openCommentsOf(name)}
      >
        {ref}
      </PictureCommentCount>
    </span>
  ) : (
    ref
  );
}

export function LineWords({ pieces }: { pieces: readonly (string | FileChip)[] }): ReactNode {
  return (
    <ReplayPrivate>
      {pieces.map((piece, at) =>
        Predicate.isString(piece) ? (
          <Fragment key={at}>{piece}</Fragment>
        ) : (
          <WordFileChip key={at} name={piece.name} file={piece} />
        ),
      )}
    </ReplayPrivate>
  );
}

type UseWordFileViewerResult = {
  readonly open: (name: string) => void;
  readonly openComments: (name: string) => void;
  readonly viewer: ReactNode;
};

function useWordFileViewer(
  files: readonly FileChip[],
  action: ViewerAction | undefined,
): UseWordFileViewerResult {
  const [viewing, setViewing] = useState<
    { readonly name: string; readonly withComments: boolean } | undefined
  >(undefined);

  const openInThread = useOpenInThread();

  const open = (name: string, withComments: boolean) => {
    const file = files.find((each) => each.name === name);

    if (!openInThread(file?.mediaId ?? file?.url, withComments)) setViewing({ name, withComments });
  };

  const at = viewing === undefined ? -1 : files.findIndex((file) => file.name === viewing.name);

  useOpenOnPictureAsk(mediaIdsOf(files), (mediaId) => {
    const name = files.find((file) => file.mediaId === mediaId)?.name;

    if (name !== undefined) open(name, true);
  });

  const viewer =
    viewing === undefined || at === -1 ? null : (
      <AttachmentViewer
        files={files}
        at={at}
        onAt={(next) => {
          const name = files[next]?.name;
          setViewing(name === undefined ? undefined : { ...viewing, name });
        }}
        onClose={() => setViewing(undefined)}
        action={action}
        withComments={viewing.withComments}
      />
    );

  return {
    open: (name) => open(name, false),
    openComments: (name) => open(name, true),
    viewer,
  };
}

export function filesInWords<File extends NamedFile>(
  files: readonly File[],
  words: string,
): readonly File[] {
  const named = [...new Set(fileMarkers(words).map((marker) => marker.name))];

  return named.flatMap((name) => {
    const file = files.find((each) => namedBy(each, name));

    return file === undefined ? [] : [file];
  });
}

export function filesBesideWords<File extends FileChip>(
  files: readonly File[],
  words: string,
): readonly File[] {
  const placed = filesInWords(files, words);

  return files.filter((file) => !placed.includes(file));
}

export interface ShownWordFiles {
  readonly named: WordFiles | undefined;
  readonly beside: readonly FileChip[];
  readonly chip: (name: string) => ReactNode;
  readonly viewer: ReactNode;
}

export function useWordFiles(
  files: readonly FileChip[],
  words: string,
  uploading = false,
  action?: ViewerAction | undefined,
): ShownWordFiles {
  const placed = filesInWords(files, words);

  const viewer = useWordFileViewer(
    placed.filter((file) => file.url !== ""),
    action,
  );

  const file = (name: string) => files.find((each) => namedBy(each, name));
  const comments = useMediaCommentCounts(files.map((each) => each.mediaId));

  const chip = (name: string) => {
    const named = file(name);
    const at = named === undefined ? -1 : files.indexOf(named);

    return (
      <WordFileChip
        name={name}
        file={named}
        onOpen={viewer.open}
        uploading={uploading}
        openComments={comments[at]?.open}
        unreadComments={comments[at]?.unread}
        onOpenComments={viewer.openComments}
      />
    );
  };

  return {
    named:
      placed.length === 0
        ? undefined
        : { names: new Set(placed.map((each) => each.name)), chip, file },
    beside: files.filter((file) => !placed.includes(file)),
    chip,
    viewer: viewer.viewer,
  };
}
