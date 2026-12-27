import type { RowSearch, RowWords } from "../components/searchable-menu/searchable-menu.js";

function tokensOf(query: string): readonly string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

function found({ label, keywords }: RowWords, query: string): boolean {
  const words = [label, ...keywords].join(" ").toLowerCase();

  return tokensOf(query).every((token) => words.includes(token));
}

function rank({ label }: RowWords, query: string): number {
  const at = label.toLowerCase().indexOf(query.toLowerCase());

  return at === -1 ? 2 : Math.min(at, 1);
}

export const STAND_IN_ROW_SEARCH: RowSearch = {
  ranked: (rows, query, wordsOf) =>
    query === ""
      ? rows.filter((row) => row.searchOnly !== true)
      : rows
          .filter((row) => found(wordsOf(row), query))
          .toSorted((a, b) => rank(wordsOf(a), query) - rank(wordsOf(b), query)),
  hit: (words, query) =>
    query !== "" && found(words, query)
      ? {
          label: tokensOf(query).flatMap((token) => {
            const start = words.label.toLowerCase().indexOf(token);

            return start === -1 ? [] : [{ start, end: start + token.length }];
          }),
        }
      : undefined,
};
