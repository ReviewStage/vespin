const QUOTE = "'";

const BACKSLASH = "\\";

export interface QuotedWord {
  readonly word: string;
  readonly end: number;
}

export function quotedWordAt(text: string, start: number): QuotedWord | undefined {
  if (text[start] !== QUOTE) return undefined;
  let word = "";
  let at = start;

  while (text[at] === QUOTE) {
    const close = text.indexOf(QUOTE, at + 1);

    if (close === -1) return undefined;
    word += text.slice(at + 1, close);
    at = close + 1;

    if (text.startsWith(`${BACKSLASH}${QUOTE}${QUOTE}`, at)) {
      word += QUOTE;
      at += 2;
    }
  }

  return { word, end: at };
}
