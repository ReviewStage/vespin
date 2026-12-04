import { CONTINUED_MARKER, isKeptComment, JSDOC_TYPE_TAG, KNIP_TAG } from "./rules.ts";

export type Span = { readonly start: number; readonly end: number };

export type Comment = Span & { readonly breaksLine: boolean };

export type Scan = {
  readonly comments: readonly Comment[];
  readonly enclosures: readonly Span[];
  readonly typedByJsdoc: boolean;
};

type Edit = { start: number; end: number; text: string };

type Cut = Edit & { line: boolean };

type Unit = Span & { readonly exact: boolean; readonly breaksLine: boolean };

type Stripped = { readonly text: string; readonly removed: number };

const OPENERS = new Set(["{", "(", "[", ":"]);
const CLOSERS = new Set(["}", ")", "]"]);
const WORD = /[\p{L}\p{N}_$]/u;
const BLOCK_COMMENT = /^\/\*\*?[\s\S]*\*\/$/;

const LINE_COMMENT = /^(\/\/|#(?!!))/;
const RUN_GAP = /^[ \t]*\r?\n[ \t]*$/;
const CONTINUED_LINE = /\\\r?\n$/;

const columnOf = (source: string, at: number): number =>
  at - (source.lastIndexOf("\n", at - 1) + 1);

const continuesRun = (source: string, previous: Span, next: Span): boolean =>
  LINE_COMMENT.test(source.slice(previous.start, previous.end)) &&
  LINE_COMMENT.test(source.slice(next.start, next.end)) &&
  RUN_GAP.test(source.slice(previous.end, next.start)) &&
  columnOf(source, previous.start) === columnOf(source, next.start);

const isSpace = (char: string | undefined): boolean =>
  char === " " || char === "\t" || char === "\r" || char === "\f" || char === "\v";

const needsSeparator = (left: string | undefined, right: string | undefined): boolean => {
  if (left === undefined || right === undefined) return false;

  if (WORD.test(left) && WORD.test(right)) return true;

  return left === right && !OPENERS.has(left) && !CLOSERS.has(left);
};

const reducedKnipTags = (text: string): string | undefined => {
  if (!BLOCK_COMMENT.test(text)) return undefined;

  const tags = [
    ...new Set([...text.matchAll(new RegExp(KNIP_TAG.source, "g"))].map((match) => match[0])),
  ];

  return tags.length === 0 ? undefined : `/** ${tags.join(" ")} */`;
};

const removableUnits = (source: string, scan: Scan) => {
  const units: Unit[] = [];
  const replacements: Edit[] = [];
  const kept: Span[] = [];
  let runHead = "";

  for (const comment of scan.comments) {
    const text = source.slice(comment.start, comment.end);
    const previous = kept.at(-1);

    if (
      isKeptComment(text) ||
      (scan.typedByJsdoc && BLOCK_COMMENT.test(text) && JSDOC_TYPE_TAG.test(text))
    ) {
      kept.push(comment);
      runHead = text;
      continue;
    }

    if (
      previous !== undefined &&
      CONTINUED_MARKER.test(runHead) &&
      continuesRun(source, previous, comment)
    ) {
      kept.push(comment);
      continue;
    }

    const reduced = reducedKnipTags(text);

    if (reduced === undefined) units.push({ ...comment, exact: false });
    else if (reduced !== text) replacements.push({ ...comment, text: reduced });

    if (reduced !== undefined) kept.push(comment);
  }

  for (const enclosure of scan.enclosures) {
    const holdsKept = kept.some(
      (comment) => comment.start >= enclosure.start && comment.end <= enclosure.end,
    );

    if (holdsKept) continue;
    const inside = (unit: Span) => unit.start >= enclosure.start && unit.end <= enclosure.end;
    const outside = units.filter((unit) => !inside(unit));

    if (outside.length === units.length) continue;
    units.length = 0;
    units.push(...outside, { ...enclosure, exact: true, breaksLine: false });
  }

  const removed = scan.comments.length - kept.length;

  return { units: units.sort((a, b) => a.start - b.start), replacements, removed };
};

const maskOf = (length: number, units: readonly Span[]): Uint8Array => {
  const mask = new Uint8Array(length);

  for (const unit of units) mask.fill(1, unit.start, unit.end);

  return mask;
};

const cutFor = (source: string, mask: Uint8Array, unit: Unit): Cut => {
  const blank = (at: number) => mask[at] === 1 || isSpace(source[at]);
  const lineStart = source.lastIndexOf("\n", unit.start - 1) + 1;
  const newline = source.indexOf("\n", unit.end);
  const lineEnd = newline === -1 ? source.length : newline;
  let before = unit.start;

  while (before > lineStart && blank(before - 1)) before -= 1;
  let after = unit.end;

  while (after < lineEnd && blank(after)) after += 1;
  const leading = before === lineStart;
  const trailing = after === lineEnd;

  const continued = CONTINUED_LINE.test(source.slice(Math.max(0, lineStart - 3), lineStart));

  if (leading && trailing && continued)
    return { start: lineStart, end: lineEnd, text: "", line: false };

  if (leading && trailing)
    return { start: lineStart, end: newline === -1 ? lineEnd : lineEnd + 1, text: "", line: true };

  if (unit.exact) return { start: unit.start, end: unit.end, text: "", line: false };

  if (trailing)
    return {
      start: before,
      end: source[lineEnd - 1] === "\r" ? lineEnd - 1 : lineEnd,
      text: "",
      line: false,
    };

  if (leading) return { start: unit.start, end: after, text: "", line: false };
  const start = before < unit.start ? before : unit.start;
  const end = before < unit.start ? unit.end : after;
  const separator = !isSpace(source[end]) && needsSeparator(source[start - 1], source[end]);

  if (unit.breaksLine && source.slice(start, end).includes("\n"))
    return { start, end, text: "\n", line: false };

  return { start, end, text: separator ? " " : "", line: false };
};

const mergedCuts = (cuts: readonly Cut[]): Cut[] => {
  const merged: Cut[] = [];

  for (const cut of [...cuts].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = merged.at(-1);

    if (last === undefined || cut.start >= last.end) {
      merged.push({ ...cut });
      continue;
    }

    last.end = Math.max(last.end, cut.end);
    last.text = last.text || cut.text;
    last.line = last.line || cut.line;
  }

  return merged;
};

const applied = (source: string, edits: readonly Cut[]) => {
  let text = "";
  let at = 0;
  const gaps: number[] = [];

  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    text += source.slice(at, edit.start);

    if (edit.line) gaps.push(text.length);
    text += edit.text;
    at = edit.end;
  }

  return { text: text + source.slice(at), gaps };
};

const isBlankLine = (line: string | undefined): boolean => line !== undefined && line.trim() === "";

const tidiedBlankLines = (text: string, gaps: readonly number[]): string => {
  if (gaps.length === 0) return text;
  const lines = text.split(/(?<=\n)/);
  const starts: number[] = [];
  let offset = 0;

  for (const line of lines) {
    starts.push(offset);
    offset += line.length;
  }

  const dropped = new Set<number>();

  const nearest = (from: number, step: number): number => {
    let index = from;

    while (index >= 0 && index < lines.length && dropped.has(index)) index += step;

    return index;
  };

  const gapLines = new Set(gaps.map((gap) => (gap >= offset ? lines.length : starts.indexOf(gap))));
  gapLines.delete(-1);

  for (const gapLine of gapLines) {
    const previous = nearest(gapLine - 1, -1);
    const next = nearest(gapLine, 1);
    const above = lines[previous];
    const below = lines[next];

    if (!isBlankLine(below) && !isBlankLine(above)) continue;

    if (
      isBlankLine(below) &&
      (above === undefined || isBlankLine(above) || OPENERS.has(above.trimEnd().at(-1) ?? ""))
    ) {
      dropped.add(next);
      continue;
    }

    if (isBlankLine(above) && (below === undefined || CLOSERS.has(below.trimStart()[0] ?? "")))
      dropped.add(previous);
  }

  return lines.filter((_, index) => !dropped.has(index)).join("");
};

export const strayComments = (source: string, scan: Scan): Span[] => {
  const { units, replacements } = removableUnits(source, scan);

  return [...units, ...replacements]
    .map(({ start, end }) => ({ start, end }))
    .sort((a, b) => a.start - b.start);
};

export const stripComments = (source: string, scan: Scan): Stripped => {
  const { units, replacements, removed } = removableUnits(source, scan);

  if (units.length === 0 && replacements.length === 0) return { text: source, removed: 0 };
  const mask = maskOf(source.length, units);
  const cuts = mergedCuts(units.map((unit) => cutFor(source, mask, unit)));

  const { text, gaps } = applied(source, [
    ...cuts,
    ...replacements.map((edit) => ({ ...edit, line: false })),
  ]);

  return { text: tidiedBlankLines(text, gaps), removed };
};
