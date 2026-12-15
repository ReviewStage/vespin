import { insideCode } from "./mention-link.js";

const PICTURE_WORD = "Picture";

const PICTURE_NAME = /^Picture (\d+)$/u;

const FILE_LEAD = "File: ";

const FILE_MARKER = /\[(?:(Picture \d+)|File: ([^[\]\n]+))\]/gu;

const UNWRITABLE = /[[\]\r\n]/gu;

const BLANK_NAME = "File";

const EXTENSION = /^(.+?)(\.[^.\s]{1,16})?$/u;

const BACKSLASH = "\\";

const CLIPBOARD_STEM = "image";

export interface FileMarkerToken {
  readonly start: number;
  readonly end: number;
  readonly name: string;
}

interface FileRun<T> {
  readonly words: string;
  readonly file: T | undefined;
}

export interface PlacedFiles<T> {
  readonly unplaced: readonly T[];
  readonly runs: readonly FileRun<T>[];
}

export function pictureName(number: number): string {
  return `${PICTURE_WORD} ${String(number)}`;
}

export function isPictureName(name: string): boolean {
  return PICTURE_NAME.test(name);
}

export function fileMarker(name: string): string {
  return isPictureName(name) ? `[${name}]` : `[${FILE_LEAD}${name}]`;
}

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

export function unusedName(name: string, used: ReadonlySet<string>): string {
  const free = (each: string) => !used.has(each) && !isPictureName(each);

  if (free(name)) return name;
  const [, stem = name, extension = ""] = EXTENSION.exec(name) ?? [];

  for (let number = 2; ; number += 1) {
    const numbered = `${stem} ${String(number)}${extension}`;

    if (free(numbered)) return numbered;
  }
}

export function attachedPictureName(name: string, used: ReadonlySet<string>): string {
  const dot = name.lastIndexOf(".");
  const stem = (dot === -1 ? name : name.slice(0, dot)).trim().toLowerCase();
  const unnamed = stem === "" || stem === CLIPBOARD_STEM;

  return unnamed ? nextPictureName(used) : unusedName(writableName(name), used);
}

interface SpelledMarker extends FileMarkerToken {
  readonly escaped: boolean;
}

function afterOddBackslashes(text: string, at: number): boolean {
  let run = 0;

  while (text[at - run - 1] === BACKSLASH) run += 1;

  return run % 2 === 1;
}

function spelledMarkers(text: string): readonly SpelledMarker[] {
  if (!text.includes("[")) return [];

  return [...text.matchAll(FILE_MARKER)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    name: match[1] ?? match[2] ?? "",
    escaped: afterOddBackslashes(text, match.index) && !insideCode(text, match.index),
  }));
}

export function writtenMarkers(text: string): readonly FileMarkerToken[] {
  return spelledMarkers(text)
    .filter((marker) => !marker.escaped)
    .map(({ start, end, name }) => ({ start, end, name }));
}

export function escapedMarkers(text: string): readonly FileMarkerToken[] {
  return spelledMarkers(text)
    .filter((marker) => marker.escaped)
    .map(({ start, end, name }) => ({ start: start - BACKSLASH.length, end, name }));
}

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

export function fileMarkers(text: string): readonly FileMarkerToken[] {
  return writtenMarkers(text).filter((marker) => !insideCode(text, marker.start));
}

export function filesMarked(words: string, names: readonly string[]): string {
  const marked = new Set(fileMarkers(words).map((marker) => marker.name));
  const lead = [...new Set(names)].flatMap((name) => (marked.has(name) ? [] : [fileMarker(name)]));

  return [...lead, words].filter((part) => part !== "").join(" ");
}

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

  const plain = escapedMarkers(said).flatMap((marker) =>
    kept.has(marker.name) ? [] : [marker.name],
  );

  return unescapedMarkers(said, new Set(plain));
}

export function nextPictureName(names: Iterable<string>): string {
  let highest = 0;

  for (const name of names) {
    const number = PICTURE_NAME.exec(name)?.[1];

    if (number !== undefined) highest = Math.max(highest, Number(number));
  }

  return pictureName(highest + 1);
}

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

export interface MarkedPicturesOf<T> {
  readonly nameOf: (file: T) => string;
  readonly isPicture: (file: T) => boolean;
  readonly renamed: (file: T, name: string) => T;
}

export interface MarkedPictures<T> {
  readonly words: string;
  readonly files: readonly T[];
}

const OPENS_BLOCK = /^(?: {4}|\t|\s*(?:[#>*+|`~-]|\d+[.)]\s|\[[^\]\n]+\]:))/u;

export function markedPictures<T>(
  words: string,
  files: readonly T[],
  of: MarkedPicturesOf<T>,
): MarkedPictures<T> {
  const markers = fileMarkers(words);
  const placed = new Set<number>();

  for (const name of new Set(markers.map((marker) => marker.name))) {
    const index = files.findIndex(
      (file) => of.nameOf(file) === name && (!isPictureName(name) || of.isPicture(file)),
    );

    if (index !== -1) placed.add(index);
  }

  const taken = new Set([
    ...markers.map((marker) => marker.name),
    ...files.flatMap((file, index) => {
      const name = of.nameOf(file);

      return placed.has(index) || isPictureName(name) || !of.isPicture(file) ? [name] : [];
    }),
  ]);

  const lead: string[] = [];

  const marked = files.map((file, index) => {
    if (placed.has(index) || !of.isPicture(file)) return file;
    const own = of.nameOf(file);

    const placedOwn = files.some(
      (other, at) => at !== index && placed.has(at) && of.nameOf(other) === own,
    );

    const free = !placedOwn && !lead.includes(fileMarker(own));

    const name = isPictureName(own)
      ? free
        ? own
        : nextPictureName(taken)
      : attachedPictureName(own, taken);

    taken.add(name);
    lead.push(fileMarker(name));

    return name === own ? file : of.renamed(file, name);
  });

  if (lead.length === 0) return { words, files };

  const led =
    words.trim() === ""
      ? lead.join(" ")
      : `${lead.join(" ")}${OPENS_BLOCK.test(words) ? "\n\n" : " "}${words}`;

  return { words: led, files: marked };
}
