import { type MatchRange, matchRanges } from "@repo/features/search-tokens";

const MARKDOWN_MARKS = /[\\`*_{}[\]()#+\-.!|~<>]/g;

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

function escaped(text: string): string {
  return text.replace(MARKDOWN_MARKS, (mark) => `\\${mark}`);
}

function isWordCharacter(character: string | undefined): boolean {
  return character !== undefined && WORD_CHARACTER.test(character);
}

function wordBound(text: string, range: MatchRange): MatchRange | undefined {
  const characters = Array.from(text.slice(range.start, range.end));
  let first = 0;
  let last = characters.length;

  while (first < last && !isWordCharacter(characters[first])) first += 1;

  while (last > first && !isWordCharacter(characters[last - 1])) last -= 1;

  if (first === last) return undefined;

  return {
    start: range.start + characters.slice(0, first).join("").length,
    end: range.end - characters.slice(last).join("").length,
  };
}

function keptRanges(text: string, marks: readonly MatchRange[]): readonly MatchRange[] {
  const ranges = marks
    .flatMap(({ start, end }) => {
      const range = {
        start: Math.max(0, Math.min(start, text.length)),
        end: Math.max(0, Math.min(end, text.length)),
      };

      return range.end > range.start ? [range] : [];
    })
    .sort((first, second) => first.start - second.start);

  return ranges.reduce<MatchRange[]>((kept, range) => {
    const last = kept.at(-1);

    if (last !== undefined && range.start <= last.end) {
      kept[kept.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
    } else {
      kept.push(range);
    }

    return kept;
  }, []);
}

function rangesMarkdown(text: string, ranges: readonly MatchRange[]): string | undefined {
  if (ranges.length === 0) return undefined;

  let marked = "";
  let from = 0;

  for (const range of ranges) {
    marked += `${escaped(text.slice(from, range.start))}**${escaped(text.slice(range.start, range.end))}**`;
    from = range.end;
  }

  return marked + escaped(text.slice(from));
}

export interface MarkedPart {
  readonly text: string;
  readonly marked: boolean;
}

export function markedParts(words: string, marks: readonly MatchRange[]): readonly MarkedPart[] {
  const parts: MarkedPart[] = [];
  let from = 0;

  for (const { start, end } of keptRanges(words, marks)) {
    parts.push({ text: words.slice(from, start), marked: false });
    parts.push({ text: words.slice(start, end), marked: true });
    from = end;
  }

  parts.push({ text: words.slice(from), marked: false });

  return parts.filter(({ text }) => text !== "");
}

export function searchedTitleMarkdown(
  title: string,
  searched: readonly string[],
): string | undefined {
  return rangesMarkdown(
    title,
    matchRanges(title, searched).flatMap((range) => wordBound(title, range) ?? []),
  );
}

export function markedWordsMarkdown(
  words: string,
  marks: readonly MatchRange[],
): string | undefined {
  return rangesMarkdown(
    words,
    keptRanges(words, marks).flatMap((range) => wordBound(words, range) ?? []),
  );
}
