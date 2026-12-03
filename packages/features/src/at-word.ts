const CLOSING = new Set([".", ",", ";", ":", "!", "?", ")", "]", "}"]);

const AT_WORD = /(^|\s)@((?:[^\s@[\]()]+(?: [^\s@[\]()]+){0,5})?)$/u;

const AT_WORD_REST = /^[^\s@[\]()￼]*/u;

export interface AtWord {
  readonly query: string;
  readonly rest: number;
}

function withoutClosing(word: string): string {
  let end = word.length;

  while (end > 0 && CLOSING.has(word[end - 1] ?? "")) end -= 1;

  return word.slice(0, end);
}

export function atWordAround(before: string, after: string): AtWord | undefined {
  const match = AT_WORD.exec(before);

  if (match === null) return undefined;
  const rest = AT_WORD_REST.exec(after)?.[0] ?? "";

  return { query: match[2] ?? "", rest: withoutClosing(rest).length };
}
