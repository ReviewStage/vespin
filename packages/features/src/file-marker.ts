import { insideCode } from "./mention-link.js";

/**
 * file-marker.ts -- a file written into a message's words where it stands: its name, and its marker, `[Picture 1]` for a picture with no name of its own and `[File: report.pdf]` for any other file, which names the attached file of that name.
 *
 * A file pasted, dropped, or picked into a message box is attached under a
 * name of its own, and its marker is written into the words where the caret
 * stood, so "this [Picture 1] next to [File: spec.pdf]" says which is which.
 * A file keeps its own name, a picture picked or dropped from disk among
 * them, made one a marker can spell (`writableName`) and one no other file of
 * the message holds (`unusedName`); a picture with no name worth keeping, a
 * pasted screenshot the clipboard calls "image.png", is named "Picture" and
 * the next number the box has not used (`attachedPictureName`). The box and
 * every surface that draws a sent message draw a marker as the file's chip;
 * the iOS app and an agent reading the words, which draw no such chip, read
 * it as the words it is, which say what stands there. The words and the files
 * still travel apart, as they always have, so a message sent before markers,
 * or by a box that writes none, reads as it did.
 *
 * Note that the two spellings cannot be taken for each other or for a
 * file's own name: a picture's marker is its whole name and nothing else,
 * a file's opens on `File: `, which no name it wraps can close early, since
 * a writable name holds no bracket and no line break, and a name is never
 * spelled as a picture's unless the file is one.
 *
 * What a model is handed puts each file right after the first marker naming
 * it, and the files no marker names where they always went (`placedFiles`);
 * a message whose words name none of its files is handed as it always was.
 *
 * A marker's words typed or pasted as words name no file: a box writes them
 * with CommonMark's escape before the bracket, `\[Picture 1]`
 * (`escapedLiteralMarkers`), which every reader passes over as words
 * (`writtenMarkers`), a Markdown reader drawing them without the backslash
 * and a box laying them back in as the words typed (`escapedMarkers`). A
 * file's marker an odd run of backslashes stands right before is written
 * with one more, so the backslashes stay words and the marker its file's.
 */

/** The word a picture's name opens on, before its number. */
const PICTURE_WORD = "Picture";

/** A picture's name, "Picture" and its number, as its file is attached under it. */
const PICTURE_NAME = /^Picture (\d+)$/u;

/** What a file's marker opens on before its name, which no picture's marker does. */
const FILE_LEAD = "File: ";

/**
 * A marker in the words: a picture's name in square brackets, or a file's
 * name after `File: ` in them. Note that a file's name holds no bracket and
 * no line break (`writableName`), so the first `]` closes it.
 */
const FILE_MARKER = /\[(?:(Picture \d+)|File: ([^[\]\n]+))\]/gu;

/** What a name may not spell, since its marker would read wrong: a bracket, which would close the marker or open another, and a line break, which no marker spans. */
const UNWRITABLE = /[[\]\r\n]/gu;

/** The name a file whose own name spells nothing a marker can carry is attached under. */
const BLANK_NAME = "File";

/** A name and the extension after it, so a numbered name keeps its type: "notes.txt" as "notes" and ".txt". */
const EXTENSION = /^(.+?)(\.[^.\s]{1,16})?$/u;

/** What escapes the character after it, as CommonMark reads one outside code. */
const BACKSLASH = "\\";

/** The stem the clipboard gives a picture pasted with no file of its own, "image.png", which says nothing of it. */
const CLIPBOARD_STEM = "image";

/** A marker found in the words: where it starts and ends, and the file it names. */
export interface FileMarkerToken {
  readonly start: number;
  readonly end: number;
  readonly name: string;
}

/** A run of the words in a message as its files are placed: the words, up to and with the marker the file after them answers to, where one does. */
interface FileRun<T> {
  readonly words: string;
  readonly file: T | undefined;
}

/** The words a message is handed in with its files placed: the files no marker names, and the runs of words, each followed by the file its marker names. */
export interface PlacedFiles<T> {
  readonly unplaced: readonly T[];
  readonly runs: readonly FileRun<T>[];
}

/** The picture of the number, as its file is attached. */
export function pictureName(number: number): string {
  return `${PICTURE_WORD} ${String(number)}`;
}

/** Whether a file's name is a picture's, "Picture" and a number. */
export function isPictureName(name: string): boolean {
  return PICTURE_NAME.test(name);
}

/** The marker naming a file, as the words carry it: a picture's name in brackets, any other's after `File: `. */
export function fileMarker(name: string): string {
  return isPictureName(name) ? `[${name}]` : `[${FILE_LEAD}${name}]`;
}

/** A file's own name made one its marker can carry: each bracket a parenthesis, each line break a space, trimmed; "File" where nothing is left. */
export function writableName(name: string): string {
  const written = name
    .replace(UNWRITABLE, (character) => {
      if (character === "[") return "(";

      if (character === "]") return ")";

      return " ";
    })
    .trim();

  return written === "" ? BLANK_NAME : written;
}

/**
 * A name for a file that is no picture which no file among `used` holds and
 * which is no picture's: the name itself where it is free, and otherwise
 * numbered before its extension, "notes 2.txt", from 2 up, so two files of
 * one name each answer a marker of their own.
 */
export function unusedName(name: string, used: ReadonlySet<string>): string {
  const free = (each: string) => !used.has(each) && !isPictureName(each);

  if (free(name)) return name;
  const [, stem = name, extension = ""] = EXTENSION.exec(name) ?? [];

  for (let number = 2; ; number += 1) {
    const numbered = `${stem} ${String(number)}${extension}`;

    if (free(numbered)) return numbered;
  }
}

/**
 * The name a picture is attached under: its own, as any other file's
 * (`writableName`, `unusedName`), where it has one, and the next picture's
 * among `used` where it has none worth keeping, as a pasted screenshot,
 * which the clipboard calls "image.png". Note that a picture re-encoded on
 * the way in keeps the name it was handed under, which its chip says.
 */
export function attachedPictureName(name: string, used: ReadonlySet<string>): string {
  // Note that the stem is cut by hand rather than by a pattern, so no name, however long, reads slowly.
  const dot = name.lastIndexOf(".");
  const stem = (dot === -1 ? name : name.slice(0, dot)).trim().toLowerCase();
  const unnamed = stem === "" || stem === CLIPBOARD_STEM;

  return unnamed ? nextPictureName(used) : unusedName(writableName(name), used);
}

/** A marker's spelling found in the words, and whether a backslash outside code escapes it into words. */
interface SpelledMarker extends FileMarkerToken {
  readonly escaped: boolean;
}

/** Whether an odd run of backslashes stands right before the place, which escapes the character there. */
function afterOddBackslashes(text: string, at: number): boolean {
  let run = 0;

  while (text[at - run - 1] === BACKSLASH) run += 1;

  return run % 2 === 1;
}

/** Every spelling of a marker in the words, in order, code's among them, each escaped where a backslash outside code stands before it. */
function spelledMarkers(text: string): readonly SpelledMarker[] {
  return [...text.matchAll(FILE_MARKER)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    name: match[1] ?? match[2] ?? "",
    escaped: afterOddBackslashes(text, match.index) && !insideCode(text, match.index),
  }));
}

/** Every marker written in the words, in order, code's among them, but none escaped into words: what the words hold of each file, which undo may bring back. */
export function writtenMarkers(text: string): readonly FileMarkerToken[] {
  return spelledMarkers(text)
    .filter((marker) => !marker.escaped)
    .map(({ start, end, name }) => ({ start, end, name }));
}

/** Every marker escaped into words, outside code, in order, from the backslash that escapes it: the words a box lays back in as typed, without it. */
export function escapedMarkers(text: string): readonly FileMarkerToken[] {
  return spelledMarkers(text)
    .filter((marker) => marker.escaped)
    .map(({ start, end, name }) => ({ start: start - BACKSLASH.length, end, name }));
}

/**
 * The words as a box sends them, `literal` answering for each place a
 * marker is spelled outside code whether it stands there as words typed
 * rather than as a file's chip: a backslash written before each one typed
 * that none escapes yet, so it names no file, and before each file's marker
 * that an odd run of backslashes would escape, so it still names its file.
 */
export function escapedLiteralMarkers(text: string, literal: (at: number) => boolean): string {
  let words = "";
  let at = 0;

  for (const marker of spelledMarkers(text)) {
    if (insideCode(text, marker.start) || literal(marker.start) === marker.escaped) continue;
    words += text.slice(at, marker.start) + BACKSLASH;
    at = marker.start;
  }

  return words + text.slice(at);
}

/**
 * The words with the backslash taken off each marker escaped into words, or
 * only off those naming one of `names` where they are given: what they read
 * as in plain text, as a copy of them puts them on the clipboard, or the
 * markers of the files named read as those files' again.
 */
export function unescapedMarkers(text: string, names?: ReadonlySet<string>): string {
  let words = "";
  let at = 0;

  for (const marker of escapedMarkers(text)) {
    if (names !== undefined && !names.has(marker.name)) continue;
    words += text.slice(at, marker.start);
    at = marker.start + BACKSLASH.length;
  }

  return words + text.slice(at);
}

/**
 * Every marker in the words outside code, in order: the markers that name
 * their files, which the box and every sent message draw as chips and a
 * model is handed the file after. Note that a marker in code is the code's
 * words, as a mention's link or a `/name` there is, so its file stands among
 * the message's files as if no marker named it.
 */
export function fileMarkers(text: string): readonly FileMarkerToken[] {
  return writtenMarkers(text).filter((marker) => !insideCode(text, marker.start));
}

/** The words with every marker outside code taken out: what a message says of its own, beside the files it names. */
export function wordsWithoutMarkers(text: string): string {
  let words = "";
  let at = 0;

  for (const marker of fileMarkers(text)) {
    words += text.slice(at, marker.start);
    at = marker.end;
  }

  return words + text.slice(at);
}

/**
 * The words with every marker outside code written as the name of the file
 * it names, "this Picture 1 next to spec.pdf": what a place that draws plain
 * words, and no chip, says of each file where the message named it, as a
 * search's snippet, a reader's ears, or a title read from the words. Where
 * `kept` is given, a marker naming one of those files stays its marker, and
 * escaped stays escaped, for words that draw that file as its chip there.
 */
export function markersAsNames(text: string, kept?: Pick<ReadonlySet<string>, "has">): string {
  let words = "";
  let at = 0;

  for (const marker of fileMarkers(text)) {
    if (kept?.has(marker.name) === true) continue;
    words += text.slice(at, marker.start) + marker.name;
    at = marker.end;
  }

  const said = words + text.slice(at);

  if (kept === undefined) return unescapedMarkers(said);

  // Note that a kept file's escaped marker keeps its backslash, so the words that draw its chip still read it as words.
  const plain = escapedMarkers(said).flatMap((marker) =>
    kept.has(marker.name) ? [] : [marker.name],
  );

  return unescapedMarkers(said, new Set(plain));
}

/** The next picture's name: one past the highest picture's number among the names, so a picture taken off frees no number a later one reuses beside its neighbor's marker. */
export function nextPictureName(names: Iterable<string>): string {
  let highest = 0;

  for (const name of names) {
    const number = PICTURE_NAME.exec(name)?.[1];

    if (number !== undefined) highest = Math.max(highest, Number(number));
  }

  return pictureName(highest + 1);
}

/**
 * The words with each file placed right after the first marker naming it, a
 * marker naming a file already placed, or none of the files, left as the
 * words it is; the files no marker names are answered apart, in the order
 * given, for the caller to hand where it always did. Nothing where no marker
 * names any file, which the caller hands as it always did. Note that two
 * files of one name answer that name's markers in turn, since a message
 * joined from two may carry both.
 */
export function placedFiles<T>(
  text: string,
  files: readonly T[],
  nameOf: (file: T) => string,
): PlacedFiles<T> | undefined {
  const unplaced = [...files];
  const runs: FileRun<T>[] = [];
  let at = 0;

  for (const marker of fileMarkers(text)) {
    const index = unplaced.findIndex((file) => nameOf(file) === marker.name);

    if (index === -1) continue;
    const [file] = unplaced.splice(index, 1);
    runs.push({ words: text.slice(at, marker.end), file });
    at = marker.end;
  }

  if (runs.length === 0) return undefined;
  runs.push({ words: text.slice(at), file: undefined });

  return { unplaced, runs };
}

/** How `markedPictures` reads and renames a message's files, whatever shape its caller keeps them in. */
export interface MarkedPicturesOf<T> {
  readonly nameOf: (file: T) => string;
  readonly isPicture: (file: T) => boolean;
  readonly renamed: (file: T, name: string) => T;
}

/** A person's words and files as `markedPictures` answers them: every picture named as a picture and marked in the words, and the picture's name each marker it rewrote names it by now, by the name the marker was written with. */
export interface MarkedPictures<T> {
  readonly words: string;
  readonly files: readonly T[];
  readonly moved: ReadonlyMap<string, string>;
}

/** Whether the words open on a Markdown block of their own, a heading, a list, a quote, a fence, or a table, which a marker written before it on its line would turn into words. */
const OPENS_BLOCK = /^\s*(?:[#>*+|`~-]|\d+[.)]\s)/u;

/**
 * A person's words and files with each picture named as a picture and
 * marked in the words, so every surface draws each as the chip its own
 * marker draws: a picture a marker names keeps its place, its marker
 * rewritten as a picture's where the box named it by its own name
 * ("[File: mockup.png]" becomes "[Picture 2]"), and a picture no marker
 * names, as a Slack message's or a line of pictures alone, is marked at the
 * start of the words, or alone where there are none. Note that a new name
 * numbers past every picture's the message holds, so it never names another
 * file, and that the files keep their order and every file that is no
 * picture keeps its name.
 */
export function markedPictures<T>(
  words: string,
  files: readonly T[],
  of: MarkedPicturesOf<T>,
): MarkedPictures<T> {
  const markers = fileMarkers(words);
  const names = [...markers.map((marker) => marker.name), ...files.map(of.nameOf)];
  let next = Number(PICTURE_NAME.exec(nextPictureName(names))?.[1] ?? 1);

  const fresh = () => {
    const name = pictureName(next);
    next += 1;

    return name;
  };

  const renamed = new Map<number, string>();
  const placed = new Set<number>();
  const moved = new Map<string, string>();
  let written = "";
  let at = 0;

  // Note that a marker names the first file of its name not yet placed, a picture's marker an image alone, as the panel's words place them.
  for (const marker of markers) {
    const index = files.findIndex(
      (file, place) =>
        !placed.has(place) &&
        of.nameOf(file) === marker.name &&
        (!isPictureName(marker.name) || of.isPicture(file)),
    );

    let name = moved.get(marker.name);

    if (index !== -1) {
      placed.add(index);
      const file = files[index];

      if (file !== undefined && of.isPicture(file) && !isPictureName(marker.name)) {
        name = fresh();
        renamed.set(index, name);
        moved.set(marker.name, name);
      }
    }

    if (name === undefined) continue;
    written += words.slice(at, marker.start) + fileMarker(name);
    at = marker.end;
  }

  written += words.slice(at);

  // Note that a picture's own name is kept where no picture placed before it holds it, so its marker names it alone.
  const taken = new Set(
    files.flatMap((file, index) =>
      placed.has(index) ? [renamed.get(index) ?? of.nameOf(file)] : [],
    ),
  );

  const lead: string[] = [];

  files.forEach((file, index) => {
    if (placed.has(index) || !of.isPicture(file)) return;
    const own = of.nameOf(file);
    const name = isPictureName(own) && !taken.has(own) ? own : fresh();

    if (name !== own) renamed.set(index, name);
    taken.add(name);
    lead.push(fileMarker(name));
  });

  const led =
    lead.length === 0
      ? written
      : written.trim() === ""
        ? lead.join(" ")
        : `${lead.join(" ")}${OPENS_BLOCK.test(written) ? "\n\n" : " "}${written}`;

  return {
    words: led,
    moved,
    files: files.map((file, index) => {
      const name = renamed.get(index);

      return name === undefined ? file : of.renamed(file, name);
    }),
  };
}
