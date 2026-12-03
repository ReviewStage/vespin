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

export function searchedTitleMarkdown(
  title: string,
  searched: readonly string[],
): string | undefined {
  const ranges = matchRanges(title, searched).flatMap((range) => wordBound(title, range) ?? []);

  if (ranges.length === 0) return undefined;

  let marked = "";
  let from = 0;

  for (const range of ranges) {
    marked += `${escaped(title.slice(from, range.start))}**${escaped(title.slice(range.start, range.end))}**`;
    from = range.end;
  }

  return marked + escaped(title.slice(from));
}
