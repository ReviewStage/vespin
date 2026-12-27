export function searchTokens(query: string): readonly string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

export function matchesTokens(lines: readonly string[], tokens: readonly string[]): boolean {
  const read = lines.map((line) => line.toLowerCase());

  return tokens.every((token) => read.some((line) => line.includes(token)));
}

export interface MatchRange {
  start: number;
  end: number;
}

function loweredWithOrigins(text: string) {
  let byCharacter = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;

  for (const character of text) {
    const low = character.toLowerCase();
    byCharacter += low;

    for (let unit = 0; unit < low.length; unit += 1) {
      starts.push(at);
      ends.push(at + character.length);
    }

    at += character.length;
  }

  const whole = text.toLowerCase();

  return { lowered: whole.length === byCharacter.length ? whole : byCharacter, starts, ends };
}

export function mergedRanges(ranges: readonly MatchRange[]): readonly MatchRange[] {
  const sorted = ranges.toSorted((a, b) => a.start - b.start || a.end - b.end);
  const merged: MatchRange[] = [];

  for (const range of sorted) {
    const last = merged.at(-1);

    if (last !== undefined && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }

  return merged;
}

export function matchRanges(text: string, tokens: readonly string[]): readonly MatchRange[] {
  const { lowered, starts, ends } = loweredWithOrigins(text);
  const found: MatchRange[] = [];

  for (const token of tokens) {
    if (token.length === 0) continue;

    for (let from = lowered.indexOf(token); from !== -1; from = lowered.indexOf(token, from + 1)) {
      found.push({ start: starts[from] ?? 0, end: ends[from + token.length - 1] ?? text.length });
    }
  }

  return mergedRanges(found);
}
