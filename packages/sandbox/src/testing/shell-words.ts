const QUOTE = "'";

const BACKSLASH = "\\";

const BLANK = /[ \t]/u;

const NEWLINE = "\n";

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

export function shellStatements(text: string): readonly (readonly string[])[] {
  const statements: string[][] = [];
  let words: string[] = [];
  let word: string | undefined;
  let at = 0;

  const endWord = () => {
    if (word !== undefined) words.push(word);
    word = undefined;
  };

  while (at < text.length) {
    const char = text[at] ?? "";
    const quoted = quotedWordAt(text, at);

    if (quoted !== undefined) {
      word = (word ?? "") + quoted.word;
      at = quoted.end;
      continue;
    }

    if (char === BACKSLASH && text[at + 1] === QUOTE) {
      word = `${word ?? ""}${QUOTE}`;
      at += 2;
      continue;
    }

    if (char === NEWLINE) {
      endWord();

      if (words.length > 0) statements.push(words);
      words = [];
    } else if (BLANK.test(char)) {
      endWord();
    } else {
      word = (word ?? "") + char;
    }

    at += 1;
  }

  endWord();

  if (words.length > 0) statements.push(words);

  return statements;
}
