import { atWordAround } from "./at-word.js";
import { MENTION_OFFER_KIND, type MentionCandidate } from "./mention-offer.js";

const CLOSING = new Set([".", ",", ";", ":", "!", "?", ")", "]", "}"]);

const LEADING_BOUNDARY = /^$|[\s(["'“‘]$/u;

const BARE_TOKEN = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/u;

const TRAILING_ONE = /(^|[\s(["'“‘])([\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*)$/u;

const TRAILING_TWO =
  /(^|[\s(["'“‘])([\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)* [\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*)$/u;

const WORD_PART = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;

const SUB_PART = /[\p{L}\p{M}\p{N}]+/gu;

const MIN_PREFIX_CHARS = 3;

const MIN_EXACT_CHARS = 2;

const MAX_BARE_MATCHES = 3;

const STOPWORDS: ReadonlySet<string> = new Set([
  "add",
  "all",
  "and",
  "any",
  "app",
  "are",
  "ask",
  "bad",
  "bar",
  "big",
  "bit",
  "box",
  "but",
  "buy",
  "can",
  "car",
  "cut",
  "day",
  "did",
  "doc",
  "due",
  "end",
  "far",
  "few",
  "fix",
  "for",
  "fun",
  "get",
  "got",
  "had",
  "has",
  "her",
  "him",
  "his",
  "hit",
  "hot",
  "how",
  "its",
  "job",
  "key",
  "law",
  "let",
  "log",
  "lot",
  "low",
  "man",
  "map",
  "may",
  "mix",
  "net",
  "new",
  "non",
  "nor",
  "not",
  "now",
  "odd",
  "off",
  "oil",
  "old",
  "one",
  "our",
  "out",
  "own",
  "pad",
  "pan",
  "par",
  "pat",
  "pay",
  "per",
  "pin",
  "pop",
  "pro",
  "put",
  "raw",
  "red",
  "row",
  "rub",
  "run",
  "sad",
  "sat",
  "saw",
  "say",
  "sea",
  "see",
  "set",
  "she",
  "six",
  "sky",
  "sub",
  "sum",
  "sun",
  "tab",
  "tag",
  "tap",
  "tax",
  "ten",
  "the",
  "tip",
  "ton",
  "too",
  "top",
  "try",
  "two",
  "use",
  "van",
  "via",
  "war",
  "was",
  "way",
  "web",
  "wet",
  "who",
  "why",
  "win",
  "won",
  "yes",
  "yet",
  "you",
  "zip",
]);

const MATCH_SCORE = {
  EXACT_FULL: 500,
  EXACT_FIRST: 400,
  EXACT_PART: 300,
  PREFIX_FULL: 250,
  PREFIX_FIRST: 200,
  PREFIX_PART: 100,
} as const;

const KIND_TIEBREAK = {
  PERSON: 20,
  MANAGER: 10,
  SELF: 0,
} as const;

export interface BareWord {
  readonly query: string;
  readonly length: number;
}

export interface BareMentionMatch<Row extends MentionCandidate = MentionCandidate> {
  readonly word: BareWord;
  readonly rows: readonly Row[];
}

function fold(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{Mn}/gu, "")
    .replace(/’/gu, "'")
    .toLowerCase()
    .trim();
}

function wordsOf(value: string): readonly string[] {
  return fold(value).match(WORD_PART) ?? [];
}

function subPartsOf(word: string): readonly string[] {
  return word.match(SUB_PART) ?? [];
}

function isBoundaryAfter(after: string): boolean {
  if (after === "") return true;
  const first = after[0] ?? "";

  return /\s/u.test(first) || CLOSING.has(first);
}

function trailingWord(before: string, pattern: RegExp): BareWord | undefined {
  const match = pattern.exec(before);
  const query = match?.[2];

  if (query === undefined || query === "") return undefined;

  const start = before.length - query.length;
  const preceding = start === 0 ? "" : before.slice(0, start);

  if (!LEADING_BOUNDARY.test(preceding)) return undefined;

  return { query, length: query.length };
}

export function bareWordsAround(before: string, after: string): readonly BareWord[] {
  if (before === "" || !isBoundaryAfter(after)) return [];

  if (atWordAround(before, after) !== undefined) return [];

  const two = trailingWord(before, TRAILING_TWO);
  const one = trailingWord(before, TRAILING_ONE);

  if (two !== undefined && one !== undefined) return [two, one];

  if (one !== undefined) return [one];

  return [];
}

function scoreCandidate(
  candidate: MentionCandidate,
  query: string,
  selfId: string | undefined,
): number {
  const foldedQuery = fold(query);

  if (foldedQuery.length < MIN_EXACT_CHARS) return 0;

  if (!BARE_TOKEN.test(foldedQuery)) return 0;

  const foldedName = fold(candidate.name);

  if (foldedName === "") return 0;

  const parts = wordsOf(candidate.name);

  if (parts.length === 0) return 0;

  const stopword = STOPWORDS.has(foldedQuery);

  const tie =
    candidate.kind === MENTION_OFFER_KIND.PERSON
      ? candidate.id === selfId
        ? KIND_TIEBREAK.SELF
        : KIND_TIEBREAK.PERSON
      : KIND_TIEBREAK.MANAGER;

  if (foldedName === foldedQuery) {
    if (stopword && foldedQuery.length <= MIN_PREFIX_CHARS) return 0;

    return MATCH_SCORE.EXACT_FULL + tie;
  }

  const firstPart = parts[0] ?? "";
  const firstSubs = subPartsOf(firstPart);

  const restParts = parts.slice(1).flatMap((part) => {
    const subs = subPartsOf(part);

    return subs.length > 1 ? [part, ...subs] : [part];
  });

  if (firstPart === foldedQuery || firstSubs[0] === foldedQuery) {
    if (stopword && foldedQuery.length <= MIN_PREFIX_CHARS) return 0;

    return MATCH_SCORE.EXACT_FIRST + tie;
  }

  if (
    foldedQuery.length >= MIN_PREFIX_CHARS &&
    !stopword &&
    (firstSubs.slice(1).includes(foldedQuery) || restParts.includes(foldedQuery))
  ) {
    return MATCH_SCORE.EXACT_PART + tie;
  }

  if (foldedQuery.length < MIN_PREFIX_CHARS || stopword) return 0;

  if (foldedQuery.includes(" ") && foldedName.startsWith(foldedQuery)) {
    return MATCH_SCORE.PREFIX_FULL + tie;
  }

  if (firstPart.startsWith(foldedQuery) || (firstSubs[0]?.startsWith(foldedQuery) ?? false)) {
    return MATCH_SCORE.PREFIX_FIRST + tie;
  }

  if (
    firstSubs.slice(1).some((sub) => sub.startsWith(foldedQuery)) ||
    restParts.some((part) => part.startsWith(foldedQuery))
  ) {
    return MATCH_SCORE.PREFIX_PART + tie;
  }

  return 0;
}

export function bareMentionMatches<Row extends MentionCandidate>(
  candidates: readonly Row[],
  before: string,
  after: string,
  selfId?: string | undefined,
): BareMentionMatch<Row> | undefined {
  if (candidates.length === 0) return undefined;

  const words = bareWordsAround(before, after);

  for (const word of words) {
    const scored = candidates
      .flatMap((row) => {
        const score = scoreCandidate(row, word.query, selfId);

        return score > 0 ? [{ row, score }] : [];
      })
      .sort((one, other) => other.score - one.score || one.row.name.localeCompare(other.row.name))
      .slice(0, MAX_BARE_MATCHES)
      .map(({ row }) => row);

    if (scored.length > 0) return { word, rows: scored };
  }

  return undefined;
}
