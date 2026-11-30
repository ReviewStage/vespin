import { chipBase64, type FileChip } from "@repo/features/attachment-model";
import {
  fileMarkers,
  isPictureName,
  type MarkedPictures,
  markedPictures,
} from "@repo/features/file-marker";
import { AttachmentRef } from "@repo/ui";
import { Predicate } from "effect";
import { createContext, Fragment, type ReactNode, useState } from "react";
import { AttachmentViewer, type ViewerAction } from "./attachment-viewer.js";
import { FileTypeIcon } from "./file-type-icon.js";

/**
 * file-chips.tsx -- the files a message names in its words (`@repo/features/file-marker`), each drawn where its marker stands as its pill, and the viewer a press opens it in.
 *
 * The message box draws each marker of a file it holds as the file's chip
 * (`message-box.tsx`), and every surface that draws a sent message draws
 * each marker of its files the same way (`skill-chip.tsx`'s `SentWords`, a
 * comment's `CommentWords`), so a message reads the same written and sent: a
 * picture's thumbnail and its name, its card hanging it larger while the
 * pointer rests on it, and any other file's type as the file tree draws it
 * and its name; a press opens it over the window as every attachment opens
 * (`attachment-viewer.tsx`), walking the message's files in the order its
 * words name them.
 */

/** The files a sent message names in its words: the names whose markers are drawn as chips, and each chip, by its name. */
export interface WordFiles {
  readonly names: ReadonlySet<string>;
  readonly chip: (name: string) => ReactNode;
  /** The file a marker of the name names, which a copy of the message carries. */
  readonly file: (name: string) => FileChip | undefined;
}

/** The files of the sent message drawn under it, which its words draw in place (`SentWords`); none outside a message, or for one whose words name none. */
export const WordFilesContext = createContext<WordFiles | undefined>(undefined);

/** Whether a file is the one a marker of the name names: a picture's marker an image of a picture's name, any other the file of that name. */
function namedBy(file: FileChip, name: string): boolean {
  if (file.name !== name) return false;

  return !isPictureName(name) || file.mediaType.startsWith("image/");
}

/** The files a message carries as a copy of it finds them, by the name its words' markers give each (`useMessageCopy`). */
export function filesByName(files: readonly FileChip[]): Pick<WordFiles, "file"> {
  return { file: (name) => files.find((each) => namedBy(each, name)) };
}

/** A file of a person's message as its words name it. */
interface NamedFile {
  readonly name: string;
  readonly mediaType: string;
}

/**
 * A person's words and files with each picture marked in the words as a
 * picture (`markedPictures`), so each picture they put in draws as its chip
 * on every surface, one their words never named, as a Slack message's or a
 * line of pictures alone, at the start of the words.
 */
export function markedPictureFiles<File extends NamedFile>(
  words: string,
  files: readonly File[],
  /** The pictures the words already draw where they stand, by their address, which take no marker. */
  drawn?: ReadonlySet<File>,
): MarkedPictures<File> {
  return markedPictures(words, files, {
    nameOf: (file) => file.name,
    isPicture: (file) => file.mediaType.startsWith("image/") && drawn?.has(file) !== true,
    renamed: (file, name) => ({ ...file, name }),
  });
}

/** A file's pill: a picture's thumbnail, or any other file's type, and its open where its bytes are here; without `onOpen`, an inert pill hanging nothing, as a row's line draws it. */
function WordFileChip({
  name,
  file,
  onOpen,
  uploading = false,
}: {
  name: string;
  /** The file, where the message holds one of that name. */
  file: FileChip | undefined;
  onOpen?: ((name: string) => void) | undefined;
  /** Whether the file is on its way up with its line, opening nothing until it is up. */
  uploading?: boolean | undefined;
}): React.JSX.Element {
  const here = file !== undefined && (chipBase64(file) !== "" || file.url !== "");
  const open = here && onOpen !== undefined ? () => onOpen(name) : undefined;
  // Note that a file whose type is not here yet is drawn by its name, a picture's as a picture's.
  const picture = file === undefined ? isPictureName(name) : file.mediaType.startsWith("image/");

  return (
    <AttachmentRef
      name={name}
      image={picture && here ? file.url : undefined}
      glyph={picture ? undefined : <FileTypeIcon name={name} />}
      onOpen={open}
      hint={onOpen !== undefined}
      uploading={uploading}
    />
  );
}

/**
 * One line of a message's words as plain words, a row's preview, in pieces:
 * its words, and each file its words name drawn where its marker stood as
 * its pill, as the thread draws the same message's: a picture's thumbnail
 * where its bytes are here, else its glyph, and its name. Note that the pill
 * presses nothing and hangs no card, because the row it stands in is the
 * press and hangs its own.
 */
export function LineWords({ pieces }: { pieces: readonly (string | FileChip)[] }): ReactNode {
  return pieces.map((piece, at) =>
    Predicate.isString(piece) ? (
      <Fragment key={at}>{piece}</Fragment>
    ) : (
      <WordFileChip key={at} name={piece.name} file={piece} />
    ),
  );
}

type UseWordFileViewerResult = {
  readonly open: (name: string) => void;
  readonly viewer: ReactNode;
};

/** The viewer a message's files open in: open one by its name, walking `files` from it, and the viewer while one is open, offering `action` beside Download where it is given. */
function useWordFileViewer(
  files: readonly FileChip[],
  action: ViewerAction | undefined,
): UseWordFileViewerResult {
  // The file open, by its name, so a file taken off meanwhile closes it rather than opening its neighbor.
  const [viewing, setViewing] = useState<string | undefined>(undefined);
  const at = viewing === undefined ? -1 : files.findIndex((file) => file.name === viewing);

  const viewer =
    at === -1 ? null : (
      <AttachmentViewer
        files={files}
        at={at}
        onAt={(next) => setViewing(files[next]?.name)}
        onClose={() => setViewing(undefined)}
        action={action}
      />
    );

  return { open: setViewing, viewer };
}

/** The files among a message's that its words name, in the order they first name each. */
function filesInWords<File extends FileChip>(
  files: readonly File[],
  words: string,
): readonly File[] {
  const named = [...new Set(fileMarkers(words).map((marker) => marker.name))];

  return named.flatMap((name) => {
    const file = files.find((each) => namedBy(each, name));

    return file === undefined ? [] : [file];
  });
}

/** The files among a message's that its words name none of, in the order given, for a row over the words that draws nothing where the words name every file. */
export function filesBesideWords<File extends FileChip>(
  files: readonly File[],
  words: string,
): readonly File[] {
  const placed = filesInWords(files, words);

  return files.filter((file) => !placed.includes(file));
}

/** A message's files as its words draw them: those the words name, for the words to draw where each marker stands, the rest for the row over them, and the viewer a chip opens. */
export interface ShownWordFiles {
  /** The files the words name; nothing where they name none, as every message written before markers. */
  readonly named: WordFiles | undefined;
  /** The files the words name none of, in the order given: those sent before markers, or named only in code. */
  readonly beside: readonly FileChip[];
  /** Any of the files' chip by its name, as a box draws one the moment its marker goes in. */
  readonly chip: (name: string) => ReactNode;
  readonly viewer: ReactNode;
}

/**
 * A message's files as its words draw them: each file its words name drawn
 * where its marker stands as its chip, opening over the window and walking
 * them in the order the words name them, and every other file left for the
 * row over the words. Files on their way up with their line (`uploading`)
 * open nothing until it lands.
 */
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

  const chip = (name: string) => (
    <WordFileChip name={name} file={file(name)} onOpen={viewer.open} uploading={uploading} />
  );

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
